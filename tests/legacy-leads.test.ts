import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { backupDatabase } from '../scripts/backup'
import { convertLeads } from '../scripts/legacy-leads'
import { insertUser } from '../server/auth'
import { Store, sha } from '../server/db'
import { open, seal, match } from '../server/lead-crypto'
import { submitLead } from '../server/sales'
import { createProject } from '../server/services/enterprise'

const key = () => randomBytes(32).toString('hex')
const label = '合成跟进仅用于离线测试'
const company = '合成雨桥设备有限公司'
const phone = '13900000001'
async function sample(t: TestContext, corrupt = false) {
  const original = { ...process.env }
  const dir = mkdtempSync(join(tmpdir(), 'geo-leads-offline-'))
  const source = join(dir, 'synthetic.sqlite')
  const input = join(dir, 'live.sqlite')
  const target = join(dir, 'candidate.sqlite')
  t.after(() => {
    for (const k of Object.keys(process.env)) if (!(k in original)) delete process.env[k]
    Object.assign(process.env, original)
    rmSync(dir, { recursive: true, force: true })
  })
  delete process.env.DATA_DIR
  delete process.env.PUBLIC_ORIGIN
  delete process.env.GEO_LEAD_PREVIOUS_KEY
  process.env.NODE_ENV = 'test'
  process.env.GEO_LEADS_OFFLINE = 'true'
  const prev = key()
  process.env.GEO_LEAD_KEY = prev
  const db = new Store('live', source)
  let pid: string
  try {
    const u = insertUser(db, 'synthetic', '合成账号', null, true)
    pid = createProject(db, u, { name: company })
    const follow = 'enc:v1:' + seal('合成旧跟进', 'legacy/' + pid + '/L1/follow')
    db.run(
      "INSERT INTO consultation_leads(id,pid,company,contact,phone,tier,note,uid,created,status,follow_note,updated) VALUES('L1',?,?,?,?,'custom',?,?,1,'pilot',?,2)",
      pid,
      company,
      '合成客户甲',
      phone,
      label,
      u.id,
      corrupt ? 'enc:v1:invalid' : follow,
    )
    const lead = submitLead(db, {
      taskId: 'T1',
      visitorHash: 'visitor',
      company,
      contact: phone,
      consent: true,
    })
    db.run(
      "INSERT INTO sales_notes(lead,author,stage,body,created) VALUES(?,?,'已联系',?,3)",
      lead.id,
      u.id,
      seal('合成销售跟进', 'note/' + lead.id),
    )
  } finally {
    db.close()
  }
  const snapshot = await backupDatabase(source, input)
  process.env.GEO_LEAD_PREVIOUS_KEY = prev
  process.env.GEO_LEAD_KEY = key()
  return { dir, input, target, pid, hash: snapshot.sha256 }
}

test('历史咨询仅在新副本补保护并轮换两套线索，来源不变，当前密钥可独立验证', async (t) => {
  const { dir, input, target, pid, hash } = await sample(t)
  const audit = await convertLeads('inspect', dir, hash)
  assert.equal(audit.counts.plaintext, 3)
  assert.equal(audit.counts.previous, 3)
  assert.equal(existsSync(target), false)
  const result = await convertLeads('migrate', dir, hash)
  assert.equal(result.counts.plaintext, 0)
  assert.equal(result.counts.previous, 0)
  assert.equal(sha(readFileSync(input)), hash)
  assert.equal(readFileSync(target).includes(label), false)
  delete process.env.GEO_LEAD_PREVIOUS_KEY
  const verified = await convertLeads('verify', dir, result.sha256)
  assert.equal(verified.counts.protected, 6)
  const db = new DatabaseSync(target, { readOnly: true })
  try {
    const legacy = db.prepare('SELECT * FROM consultation_leads').get()!
    assert.equal(legacy.pid, pid)
    assert.equal(legacy.status, 'pilot')
    assert.equal(legacy.updated, 2)
    const legacyValue = (field: string, scope: string) =>
      open(String(legacy[field]).slice('enc:v1:'.length), 'legacy/' + pid + '/L1/' + scope)
    assert.equal(legacyValue('note', 'note'), label)
    assert.equal(legacyValue('contact', 'contact'), '合成客户甲')
    assert.equal(legacyValue('phone', 'phone'), phone)
    assert.equal(legacyValue('follow_note', 'follow'), '合成旧跟进')
    const sales = db.prepare('SELECT * FROM sales_leads').get()!
    assert.equal(open(String(sales.contact), 'phone/' + sales.id), phone)
    assert.equal(sales.match_key, match(phone, company))
    const note = db.prepare('SELECT * FROM sales_notes').get()!
    assert.equal(open(String(note.body), 'note/' + note.lead), '合成销售跟进')
  } finally {
    db.close()
  }
  const output = execFileSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/legacy-leads.ts', 'verify', dir, result.sha256],
    { encoding: 'utf8' },
  )
  for (const value of [label, company, phone, pid, process.env.GEO_LEAD_KEY!, dir])
    assert.ok(!output.includes(value))
})

test('拒绝原库环境、摘要不符、旧密钥缺失、关联日志及覆盖已有文件', async (t) => {
  const { dir, input, target, hash } = await sample(t)
  const run = () => convertLeads('migrate', dir, hash)
  process.env.NODE_ENV = 'production'
  await assert.rejects(run)
  process.env.NODE_ENV = 'test'
  await assert.rejects(convertLeads('migrate', dir, '0'.repeat(64)))
  const prev = process.env.GEO_LEAD_PREVIOUS_KEY
  delete process.env.GEO_LEAD_PREVIOUS_KEY
  await assert.rejects(run)
  process.env.GEO_LEAD_PREVIOUS_KEY = prev!
  assert.equal(existsSync(target), false)
  writeFileSync(target + '-wal', 'sentinel')
  await assert.rejects(run)
  rmSync(target + '-wal')
  writeFileSync(target, '不得覆盖')
  await assert.rejects(run)
  assert.equal(readFileSync(target, 'utf8'), '不得覆盖')
  linkSync(input, join(dir, 'alias.sqlite'))
  await assert.rejects(convertLeads('inspect', dir, hash))
  assert.equal(sha(readFileSync(input)), hash)
})

test('受保护字段损坏时拒绝将密文当明文重新加密，不遗留半成品', async (t) => {
  const { dir, input, target, hash } = await sample(t, true)
  await assert.rejects(convertLeads('migrate', dir, hash))
  assert.equal(existsSync(target), false)
  assert.equal(sha(readFileSync(input)), hash)
  assert.ok(!readdirSync(dir).some((name) => name.startsWith('.geo-lead-job-')))
})
