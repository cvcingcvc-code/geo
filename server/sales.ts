import { seal, open, match, leadKey, keyTag } from './lead-crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { containsSecretPattern } from '../shared/sampling-assist'
import { audit, encoded, insertUser, sessionUser, type User } from './auth'
import { day, ensure, uid, type Store } from './db'

const channels = ['官网', '小红书', '企业微信', '线下', '转介绍', '其他']
const stages = [
  '新增线索',
  '待联系',
  '已联系',
  '有意向',
  '已报价',
  '试点中',
  '已签约',
  '已成交',
  '已关闭',
  '待续费',
] as const

function write<T>(db: Store, fn: () => T) {
  ensure(db.realm === 'live', '仅限正式服务', 403)
  return db.sql.isTransaction ? fn() : db.transaction(fn)
}
const reference = z.string().trim().min(1).max(160)
const inputSchema = z.object({
  taskId: reference,
  visitorHash: reference,
  company: reference,
  contact: z
    .string()
    .trim()
    .regex(/^1[3-9]\d{9}$/, '请填写内地手机号'),
  consent: z.boolean(),
  channel: z.string().max(32).optional(),
})

// 只由完成了会话和任务归属校验的公开诊断处理器调用。字段不可直接透传客户端。
export function submitLead(db: Store, input: z.input<typeof inputSchema>): { id: string } {
  const { taskId, visitorHash, contact, company, channel, consent } = inputSchema.parse(input)
  ensure(consent, '请单独同意由基连互动联系并保存本次复核申请')
  ensure(!containsSecretPattern(company) && !/1[3-9]\d{9}|@/.test(company), '名称不得包含联系方式或凭据')
  return write(db, () => {
    const old = db.get<{ id: string; contact: string; company: string; expires: number }>(
      'SELECT id,contact,company,expires FROM sales_leads WHERE task=? AND visitor=?',
      taskId,
      visitorHash,
    )
    if (old) {
      ensure(
        old.expires > Date.now() &&
          old.company === company &&
          open(old.contact, 'phone/' + old.id) === contact,
        '该任务已提交复核申请，请先撤回原申请',
        409,
      )
      return { id: old.id }
    }
    const id = uid('L')
    const now = Date.now()
    const source = channel && channels.includes(channel) ? channel : '官网'
    db.run(
      `INSERT INTO sales_leads(id,task,visitor,company,channel,contact,match_key,masked,notice,purpose,created,expires)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      taskId,
      visitorHash,
      company,
      source,
      seal(contact, 'phone/' + id),
      match(contact, company),
      contact.slice(0, 3) + '****' + contact.slice(-4),
      '人工复核授权 v1 · 自愿提交 · 保留90天',
      '本次诊断的人工复核及咨询跟进',
      now,
      now + 90 * day,
    )
    return { id }
  })
}
export function revokeLead(db: Store, taskId: string, visitorHash: string) {
  return write(db, () => {
    db.run('DELETE FROM sales_leads WHERE task=? AND visitor=?', taskId, visitorHash)
    return { ok: true }
  })
}
export function pruneSales(db: Store) {
  if (db.realm === 'live') db.run('DELETE FROM sales_leads WHERE expires<=?', Date.now())
}

function rotate(db: Store) {
  const tag = keyTag(leadKey()) + '.%'
  const leads = db.all<{ id: string; company: string; contact: string }>(
    'SELECT id,company,contact FROM sales_leads WHERE contact NOT LIKE ? LIMIT 100',
    tag,
  )
  for (const item of leads) {
    const phone = open(item.contact, 'phone/' + item.id)
    db.run(
      'UPDATE sales_leads SET contact=?,match_key=? WHERE id=?',
      seal(phone, 'phone/' + item.id),
      match(phone, item.company),
      item.id,
    )
  }
  const notes = db.all<{ lead: string; seq: number; body: string }>(
    'SELECT lead,seq,body FROM sales_notes WHERE body NOT LIKE ? LIMIT 300',
    tag,
  )
  for (const item of notes) {
    const scope = 'note/' + item.lead
    db.run('UPDATE sales_notes SET body=? WHERE seq=?', seal(open(item.body, scope), scope), item.seq)
  }
  return {
    remaining:
      db.count('SELECT count(*) n FROM sales_leads WHERE contact NOT LIKE ?', tag) +
      db.count('SELECT count(*) n FROM sales_notes WHERE body NOT LIKE ?', tag),
  }
}

type Ledger = {
  booked: number | null
  received: number | null
  refunds: number | null
  service: number | null
  unresolved: number
  paying: number
}
const rate = (n: number, base: number) => (base ? Math.round((n / base) * 1000) / 10 : null)
// 候选和结论分开。退款后不再使用原订单或前序已退款订单作为续费依据。
const reviews = `WITH paid AS (
  SELECT id,pid,paid_at,amount_fen,lag(id) OVER(PARTITION BY pid ORDER BY paid_at,rowid) AS previousOrder
  FROM billing_orders
  WHERE status='paid' AND paid_at IS NOT NULL AND amount_fen>0 AND trim(contract_ref)<>''
    AND payment_channel='offline_contract' AND tier<>'trial'
), targets AS (
  SELECT pid,'order' kind,id item,previousOrder basis,paid_at stamp,amount_fen amount FROM paid WHERE previousOrder IS NOT NULL
  UNION ALL
  SELECT m.pid,'expiry',CAST(m.expires_at AS TEXT),CAST(m.updated_at AS TEXT),m.expires_at,NULL
  FROM project_memberships m WHERE m.status IN ('active','expired') AND m.tier<>'trial' AND m.expires_at<=?
    AND EXISTS(SELECT 1 FROM paid p WHERE p.pid=m.pid AND p.paid_at>=m.started_at AND p.paid_at<m.expires_at)
), candidates AS (
  SELECT t.*,coalesce(r.revision,0) revision,r.decision FROM targets t LEFT JOIN sales_reviews r
   ON (r.pid,r.kind,r.item,r.basis)=(t.pid,t.kind,t.item,t.basis) AND r.revision=(
     SELECT max(x.revision) FROM sales_reviews x WHERE (x.pid,x.kind,x.item,x.basis)=(t.pid,t.kind,t.item,t.basis))
) `
const decisionSchema = z.object({
  pid: reference,
  kind: z.enum(['order', 'expiry']),
  item: reference,
  basis: reference,
  revision: z.number().int().min(0),
  decision: z.enum(['续费', '其他付款', '流失', '重新联系']),
})
type Review = z.infer<typeof decisionSchema>
function outcomes(db: Store, now: number, page: number) {
  const totals = db.one<{
    paidCandidates: number
    renewed: number
    lost: number
    recontact: number
    orderCheck: number
    expiryCheck: number
    total: number
  }>(
    reviews +
      `SELECT
      count(CASE WHEN kind='order' THEN 1 END) paidCandidates,
      count(DISTINCT CASE WHEN decision='续费' THEN pid END) renewed,
      count(CASE WHEN decision='流失' THEN 1 END) lost,
      count(CASE WHEN decision='重新联系' THEN 1 END) recontact,
      count(CASE WHEN kind='order' AND decision IS NULL THEN 1 END) orderCheck,
      count(CASE WHEN kind='expiry' AND decision IS NULL THEN 1 END) expiryCheck,
      count(*) total FROM candidates`,
    now,
  )
  const rows = db.all<
    Omit<Review, 'decision'> & {
      decision: Review['decision'] | null
      company: string
      stamp: number
      amount: number | null
    }
  >(
    reviews +
      `SELECT c.*,p.name company FROM candidates c JOIN projects p ON p.id=c.pid
      ORDER BY decision IS NOT NULL,stamp DESC,c.pid,c.kind,c.item LIMIT 12 OFFSET ?`,
    now,
    (page - 1) * 12,
  )
  return {
    ...totals,
    renewed: totals.renewed || (totals.orderCheck || !totals.paidCandidates ? null : 0),
    lost: totals.lost || (totals.expiryCheck || !totals.recontact ? null : 0),
    recontact: totals.recontact || (totals.expiryCheck || !totals.lost ? null : 0),
    rows,
    page,
  }
}

function decide(db: Store, user: User, input: unknown) {
  const { pid, kind, item, basis, revision, decision } = decisionSchema.parse(input)
  ensure((kind === 'order') === ['续费', '其他付款'].includes(decision), '请按核实项目选择结论')
  const now = Date.now()
  ensure(
    db.get(
      reviews + `SELECT 1 FROM candidates WHERE pid=? AND kind=? AND item=? AND basis=? AND revision=?`,
      now,
      pid,
      kind,
      item,
      basis,
      revision,
    ),
    '核实依据已变化，请刷新并检查订单、服务期及最新结论',
    409,
  )
  db.run(
    `INSERT INTO sales_reviews(pid,kind,item,basis,revision,decision,actor,created) VALUES(?,?,?,?,?,?,?,?)`,
    pid,
    kind,
    item,
    basis,
    revision + 1,
    decision,
    user.id,
    now,
  )
  audit(db, null, user.id, '确认客户状态 · ' + decision, [pid, kind, item, revision + 1].join('/'))
  return { ok: true }
}

function overview(db: Store, now: number, reviewPage: number) {
  // 同一新访客队列。只数仍在授权期内的任务，避免将所有历史留资与今日访问相除。
  const start = now - day
  const funnel = db.one<{
    visits: number
    started: number
    finished: number
    reports: number
    submitted: number
  }>(
    `SELECT count(DISTINCT v.visitorHash) visits,count(DISTINCT t.visitorHash) started,
     count(DISTINCT CASE WHEN t.state='complete' THEN t.visitorHash END) finished,
     count(DISTINCT CASE WHEN t.valid>0 AND t.state IN ('partial','complete') THEN t.id END) reports,
     count(DISTINCT l.visitor) submitted
     FROM quick_visits v LEFT JOIN quick_tasks t ON t.visitorHash=v.visitorHash AND t.expires>?
     LEFT JOIN sales_leads l ON l.visitor=t.visitorHash AND l.task=t.id AND l.expires>?
     WHERE v.created>=? AND v.expires>?`,
    now,
    now,
    start,
    now,
  )
  const contacts = db.one<{ total: number; qualified: number; followed: number; signed: number }>(
    `SELECT count(*) total,
     count(CASE WHEN l.stage IN ('有意向','已报价','试点中','已签约','已成交','待续费') THEN 1 END) qualified,
     count(CASE WHEN EXISTS(SELECT 1 FROM sales_notes n WHERE n.lead=l.id) THEN 1 END) followed,
     count(CASE WHEN o.status='paid' AND o.contract_ref<>'' THEN 1 END) signed
     FROM sales_leads l LEFT JOIN billing_orders o ON o.id=l.order_id WHERE l.expires>?`,
    now,
  )
  const sources = db.all<{ channel: string; count: number }>(
    'SELECT channel,count(*) count FROM sales_leads WHERE expires>? GROUP BY channel ORDER BY count DESC',
    now,
  )
  const ledger = db.one<Ledger>(
    `SELECT sum(CASE WHEN o.contract_ref<>'' THEN o.amount_fen END) booked,
     sum(o.amount_fen) received,
     CASE WHEN count(CASE WHEN o.status='refunded' AND a.refund_ref IS NULL THEN 1 END)=0
      THEN sum(CASE WHEN o.status='refunded' THEN o.amount_fen ELSE 0 END) END refunds,
     CASE WHEN count(a.service_fen)=count(*) THEN sum(a.service_fen) END service,
     count(CASE WHEN o.status='refunded' AND a.refund_ref IS NULL THEN 1 END) unresolved,
     count(DISTINCT CASE WHEN o.status='paid' AND o.amount_fen>0 THEN o.pid END) paying
     FROM billing_orders o LEFT JOIN sales_accounts a ON a.order_id=o.id
     WHERE o.status IN ('paid','refunded') AND o.paid_at IS NOT NULL`,
  )
  const spending = db.one<{ api: number | null; pending: number }>(
    `SELECT CASE WHEN count(c.id)=count(s.job) THEN coalesce(sum(s.cents),0) END api,
     count(c.id)-count(s.job) pending FROM costs c LEFT JOIN settlements s ON s.job=c.job AND s.pid=c.pid`,
  )
  const initial = db.one<{ actual: number | null; pending: number }>(
    'SELECT sum(actual) actual,count(*)-count(actual) pending FROM public_costs',
  )
  spending.pending += initial.pending
  spending.api = spending.pending || spending.api == null ? null : spending.api + (initial.actual ?? 0)
  const gross =
    ledger.received == null || ledger.refunds == null || ledger.service == null || spending.api == null
      ? null
      : ledger.received - ledger.refunds - ledger.service - spending.api
  const members = db.one<{ active: number; ended: number; due: number }>(
    `SELECT count(CASE WHEN status='active' AND expires_at>? THEN 1 END) active,
     count(CASE WHEN expires_at<=? THEN 1 END) ended,
     count(CASE WHEN status='active' AND expires_at>? AND expires_at<=? THEN 1 END) due FROM project_memberships`,
    now,
    now,
    now,
    now + 30 * day,
  )
  const renewals = db.count(
    `SELECT count(*) n FROM (SELECT pid FROM billing_orders WHERE status='paid'
      AND amount_fen>0 GROUP BY pid HAVING count(*)>1)`,
  )
  const added = db.count('SELECT count(*) n FROM projects WHERE created>=?', now - 30 * day)
  const renew = db.all<{ name: string; due: number }>(
    `SELECT p.name,m.expires_at due FROM project_memberships m JOIN projects p ON p.id=m.pid
     WHERE m.status='active' AND m.expires_at>? AND m.expires_at<=? ORDER BY m.expires_at LIMIT 50`,
    now,
    now + 30 * day,
  )
  const orders = db.all<{
    id: string
    company: string
    amount: number
    status: string
    cost: number | null
    reconciled: number
  }>(
    `SELECT o.id,p.name company,o.amount_fen amount,o.status,a.service_fen cost,
      a.refund_ref IS NOT NULL reconciled
      FROM billing_orders o JOIN projects p ON o.pid=p.id LEFT JOIN sales_accounts a ON a.order_id=o.id
      WHERE o.status IN ('paid','refunded') AND o.paid_at IS NOT NULL
      ORDER BY (a.service_fen IS NULL OR (o.status='refunded' AND a.refund_ref IS NULL)) DESC,
      o.paid_at DESC LIMIT 50`,
  )
  return {
    funnel,
    contacts,
    sources,
    ledger,
    spending,
    gross,
    members,
    outcomes: outcomes(db, now, reviewPage),
    renewals,
    added,
    renew,
    orders,
    conversion: rate(funnel.submitted, funnel.visits),
    followRate: rate(contacts.followed, contacts.total),
    signedRate: rate(contacts.signed, contacts.total),
  }
}

type Lead = {
  id: string
  company: string
  masked: string
  owner: string | null
  stage: (typeof stages)[number]
  channel: string
  created: number
  expires: number
  reminder: number | null
  revision: number
  duplicate: number
  linked: number
  due: number | null
  refunded: number
}

const search = z.object({
  reviewPage: z.coerce.number().int().min(1).max(100000).default(1),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  text: z.string().trim().max(100).default(''),
  stage: z.string().max(10).default(''),
  due: z.enum(['1', '0']).default('0'),
})
function board(db: Store, user: User, query: unknown) {
  const filter = search.parse(query)
  const admin = !!user.admin
  const now = Date.now()
  const scope = ` FROM sales_leads l LEFT JOIN billing_orders o ON l.order_id=o.id
     LEFT JOIN project_memberships m ON m.pid=o.pid
     WHERE l.expires>? AND (?=1 OR l.owner=?) AND (?='' OR l.stage=?)
     AND (instr(l.company,?)>0 OR instr(l.id,?)>0) AND (?='0' OR l.reminder<=?)`
  const args = [
    now,
    user.admin,
    user.id,
    filter.stage,
    filter.stage,
    filter.text,
    filter.text,
    filter.due,
    now,
  ]
  const leads = db.all<Lead>(
    `SELECT l.id,l.company,l.masked,l.owner,l.stage,l.channel,l.created,l.expires,l.reminder,l.revision,
      CASE WHEN ?=1 THEN EXISTS(SELECT 1 FROM sales_leads x WHERE x.match_key=l.match_key
       AND x.id<>l.id AND x.expires>?) ELSE 0 END duplicate,
      l.order_id IS NOT NULL linked, m.expires_at due, coalesce(o.status='refunded',0) refunded` +
      scope +
      ' ORDER BY l.reminder IS NULL,l.reminder,l.created DESC,l.id LIMIT 25 OFFSET ?',
    user.admin,
    now,
    ...args,
    (filter.page - 1) * 25,
  )
  return {
    admin,
    user: user.displayName,
    actor: user.id,
    stages,
    now,
    leads,
    page: filter.page,
    total: db.count('SELECT count(*) n' + scope, ...args),
    overview: admin ? overview(db, now, filter.reviewPage) : null,
    sellers: admin
      ? db.all<{ id: string; displayName: string; username: string }>(
          `SELECT u.id,u.displayName,u.username FROM users u JOIN sales_seats s ON u.id=s.uid
           WHERE s.disabled IS NULL AND u.active=1 ORDER BY u.displayName`,
        )
      : [],
  }
}
export type SalesBoard = ReturnType<typeof board>

function staff(live: Store, req: FastifyRequest) {
  const token = req.cookies.geo_session || ''
  const user = token.startsWith('live.') && live.realm === 'live' && sessionUser(live, token)
  ensure(user, '请使用正式账号登录', 401)
  ensure(
    user.admin || live.get('SELECT 1 FROM sales_seats WHERE uid=? AND disabled IS NULL', user.id),
    '仅开放给平台管理员与专职销售',
    403,
  )
  return user
}
const confirmation = z.object({ confirmed: z.literal(true) })
const action = z.object({ id: reference, revision: z.number().int().positive() })
const opSchema = z.object({
  op: z.enum([
    'create',
    'disable',
    'assign',
    'follow',
    'history',
    'reveal',
    'erase',
    'rotate',
    'link',
    'ledger',
    'decide',
  ]),
})
const adminOnly = (user: User) => ensure(user.admin, '仅平台管理员可操作', 403)
function seller(live: Store, body: unknown) {
  const { owner } = z.object({ owner: reference }).parse(body)
  ensure(
    live.get(
      'SELECT 1 FROM sales_seats s JOIN users u ON s.uid=u.id WHERE s.uid=? AND s.disabled IS NULL AND u.active=1',
      owner,
    ),
    '销售账号不可用',
    404,
  )
  return owner
}
function post(db: Store, user: User, body: unknown) {
  const { op } = opSchema.parse(body)
  if (!['follow', 'history', 'reveal'].includes(op)) adminOnly(user)
  if (['disable', 'link', 'erase', 'rotate', 'ledger', 'reveal', 'decide'].includes(op))
    confirmation.parse(body)
  if (op === 'decide') return decide(db, user, body)
  if (op === 'disable') {
    const owner = seller(db, body)
    db.run('UPDATE sales_seats SET disabled=? WHERE uid=?', Date.now(), owner)
    db.run('UPDATE users SET active=0 WHERE id=? AND admin=0', owner)
    db.run('DELETE FROM sessions WHERE uid=?', owner)
    db.run('UPDATE sales_leads SET owner=NULL,revision=revision+1 WHERE owner=?', owner)
    audit(db, null, user.id, '停用销售账号并释放线索', owner)
    return { ok: true }
  }
  if (op === 'rotate') {
    const result = rotate(db)
    audit(db, null, user.id, '轮换咨询密钥', String(result.remaining))
    return result
  }
  if (op === 'ledger') {
    const { order, cost, receipt } = z
      .object({
        order: reference,
        cost: z.number().int().min(0).max(100_000_000),
        receipt: z.string().trim().max(80).default(''),
      })
      .parse(body)
    const bill = db.one<{ status: string; refund: string | null }>(
      `SELECT o.status,a.refund_ref refund FROM billing_orders o LEFT JOIN sales_accounts a ON a.order_id=o.id
       WHERE o.id=? AND o.status IN ('paid','refunded') AND o.paid_at IS NOT NULL`,
      order,
    )
    ensure(!containsSecretPattern(receipt) && !/1[3-9]\d{9}|@/.test(receipt), '凭证不能含密钥或联系方式')
    if (bill.status === 'refunded') {
      ensure(bill.refund || receipt.length >= 3, '请先核对实际退款并录入凭证编号')
      ensure(!bill.refund || !receipt || receipt === bill.refund, '已确认的退款凭证不能覆盖')
    } else ensure(!receipt, '此订单尚未登记退款')
    db.run(
      `INSERT INTO sales_accounts(order_id,service_fen,refund_ref,operator,updated) VALUES(?,?,?,?,?)
       ON CONFLICT(order_id) DO UPDATE SET service_fen=excluded.service_fen,refund_ref=excluded.refund_ref,
       operator=excluded.operator,updated=excluded.updated`,
      order,
      cost,
      bill.refund || receipt || null,
      user.id,
      Date.now(),
    )
    audit(db, null, user.id, '核对服务成本与退款', order)
    return { ok: true }
  }
  const { id, revision } = action.parse(body)
  const lead = db.one<{
    company: string
    revision: number
    contact: string
    order_id: string | null
    expires: number
  }>(
    `SELECT company,revision,contact,order_id,expires FROM sales_leads
     WHERE id=? AND expires>? AND (?=1 OR owner=?)`,
    id,
    Date.now(),
    user.admin,
    user.id,
  )
  ensure(lead.revision === revision, '线索已更新，请刷新后继续', 409)
  if (op === 'erase') {
    db.run('DELETE FROM sales_leads WHERE id=?', id)
    audit(db, null, user.id, '按申请删除咨询与跟进资料', id)
    return { ok: true }
  }
  if (op === 'assign') {
    const owner = seller(db, body)
    db.run(
      `UPDATE sales_leads SET owner=?,revision=revision+1,
        stage=CASE WHEN stage='新增线索' THEN '待联系' ELSE stage END WHERE id=?`,
      owner,
      id,
    )
    audit(db, null, user.id, '分配咨询', id + '/' + owner)
    return { ok: true }
  }
  if (op === 'reveal') {
    ensure(
      db.count(
        'SELECT count(*) n FROM audit WHERE uid=? AND action=? AND created>=?',
        user.id,
        '查看咨询电话',
        Date.now() - 60_000,
      ) < 10,
      '查看电话过于频繁，请稍后再试',
      429,
    )
    const phone = open(lead.contact, 'phone/' + id)
    audit(db, null, user.id, '查看咨询电话', id)
    return { phone }
  }
  if (op === 'history') {
    const notes = db.all<{ created: number; stage: string; body: string; author: string }>(
      `SELECT n.created,n.stage,n.body,u.displayName author FROM sales_notes n JOIN users u ON n.author=u.id
       WHERE lead=? ORDER BY seq DESC LIMIT 50`,
      id,
    )
    audit(db, null, user.id, '查看咨询跟进', id)
    return { notes: notes.map((n) => ({ ...n, body: open(n.body, 'note/' + id) })) }
  }
  if (op === 'link') {
    const { order } = z.object({ order: reference }).parse(body)
    const bill = db.one<{ company: string; brand: string | null; status: string }>(
      `SELECT p.name company,json_extract(p.profile,'$.brand') brand,o.status
       FROM billing_orders o JOIN projects p ON o.pid=p.id WHERE o.id=?
       AND o.payment_channel='offline_contract' AND o.status IN ('paid','pending_payment')`,
      order,
    )
    ensure(!lead.order_id || order === lead.order_id, '已有订单关联，禁止覆盖', 409)
    ensure([bill.company, bill.brand].includes(lead.company), '企业或品牌不匹配，请核对订单')
    ensure(
      !db.get(
        `SELECT 1 FROM sales_conversions
         WHERE (lead=? AND order_id<>?) OR (order_id=? AND lead IS NOT ?)`,
        id,
        order,
        order,
        id,
      ),
      '线索与原转单记录不一致，已撤回的转单也不能重新绑定',
      409,
    )
    const stage = bill.status === 'paid' ? '已成交' : '已签约'
    db.run('UPDATE sales_leads SET order_id=?,stage=?,revision=revision+1 WHERE id=?', order, stage, id)
    audit(db, null, user.id, '确认已签合同并绑定订单', id + '/' + order)
    return { ok: true }
  }
  ensure(op === 'follow', '未知的销售操作')
  const { stage, note, reminder } = z
    .object({
      stage: z.enum(stages),
      note: z.string().trim().min(1).max(500),
      reminder: z.number().int().positive().nullable().default(null),
    })
    .parse(body)
  ensure(!containsSecretPattern(note) && !/1[3-9]\d{9}|@/.test(note), '记录中不得填写联系方式或凭据')
  ensure(!reminder || (reminder > Date.now() && reminder < lead.expires), '提醒需在当前时间和授权到期之间')
  if (['已签约', '已成交', '待续费'].includes(stage)) {
    const order =
      lead.order_id &&
      db.get<{ status: string }>('SELECT status FROM billing_orders WHERE id=?', lead.order_id)
    ensure(
      order && (order.status === 'paid' || (stage === '已签约' && order.status === 'pending_payment')),
      '请管理员确认合同并关联相应订单，成交或待续费需完成收款核销',
    )
  }
  db.run(
    'INSERT INTO sales_notes(lead,author,stage,body,created) VALUES(?,?,?,?,?)',
    id,
    user.id,
    stage,
    seal(note, 'note/' + id),
    Date.now(),
  )
  db.run(
    'UPDATE sales_leads SET stage=?,reminder=?,revision=revision+1 WHERE id=?',
    stage,
    stage === '已关闭' ? null : reminder,
    id,
  )
  audit(db, null, user.id, '记录跟进 · ' + stage, id)
  return { ok: true }
}

export function registerSales(app: FastifyInstance, live: Store) {
  // 只核验当前屏幕已显示的编号，不回传线索，也不依赖翻页位置。
  app.post('/api/sales/access', { bodyLimit: 4096 }, async (req) =>
    live.transaction(() => {
      const user = staff(live, req)
      const { actor, ids } = z
        .object({ actor: reference, ids: z.array(reference).max(25) })
        .parse(req.body)
      const now = Date.now()
      const allowed =
        actor === user.id &&
        ids.every((id) =>
          live.get(
            'SELECT 1 FROM sales_leads WHERE id=? AND expires>? AND (?=1 OR owner=?)',
            id,
            now,
            user.admin,
            user.id,
          ),
        )
      return { allowed, admin: !!user.admin }
    }, true),
  )
  app.get('/api/sales', async (req) =>
    live.transaction(() => board(live, staff(live, req), req.query), true),
  )
  app.post('/api/sales', { bodyLimit: 8192 }, async (req) => {
    const user = staff(live, req)
    if (opSchema.parse(req.body).op === 'create') {
      adminOnly(user)
      const data = z
        .object({ username: reference, displayName: reference, password: z.string() })
        .parse(req.body)
      const password = await encoded(data.password)
      return write(live, () => {
        const verified = staff(live, req)
        adminOnly(verified)
        const account = insertUser(live, data.username, data.displayName, password)
        live.run('INSERT INTO sales_seats(uid,created) VALUES(?,?)', account.id, Date.now())
        audit(live, null, verified.id, '新增专职销售', account.id)
        return { id: account.id }
      })
    }
    return write(live, () => post(live, staff(live, req), req.body))
  })
}
