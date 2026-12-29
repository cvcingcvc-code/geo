import { profileSchema, type Project } from '../../shared/project'
import { operations, projects, audit, demoAccounts, type User, type Ctx } from '../auth'
import { Store, ensure, uid, json } from '../db'

export function protectedProfiles(db: Store) {
  return db.realm === 'live' && process.env.GEO_REQUIRE_ENTITLEMENTS === 'true'
}

function parseProfile(db: Store, body: unknown) {
  const profile = profileSchema.parse(body)
  if (protectedProfiles(db))
    ensure(
      !profile.contact && !profile.contract,
      '请通过咨询与合同模块管理联系方式和协议，企业档案仅录公开资料',
    )
  return profile
}

export function createProject(db: Store, user: User, body: unknown) {
  ensure(
    user.admin || projects(db, user).some((x) => x.role === 'operator'),
    '仅管理员和运营可以建项目',
    403,
  )
  const { name, target, ...profile } = parseProfile(db, body)
  const id = uid('p'),
    now = Date.now()
  db.run('INSERT INTO projects VALUES (?,?,?,?,?,?)', id, name, target, json(profile), now, now)
  if (db.realm === 'demo') {
    for (const [role, account] of Object.entries(demoAccounts(db))) {
      if (role !== 'admin') db.run('INSERT INTO members VALUES (?,?,?)', id, account.id, role)
    }
  } else if (!user.admin) db.run('INSERT INTO members VALUES (?,?,?)', id, user.id, 'operator')
  audit(db, id, user.id, '新建企业', id)
  return id
}
export function project({ db, pid }: Ctx): Project {
  const { profile, ...row } = db.one<
    Omit<Project, keyof import('../../shared/project').Profile> & {
      profile: string
      name: string
      target: number
    }
  >('SELECT * FROM projects WHERE id=?', pid)
  const values = JSON.parse(profile)
  return { ...values, ...row, ...(protectedProfiles(db) ? { contact: '', contract: '' } : {}) }
}
export function saveProject(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { pid, db } = ctx
  const { name, target, ...profile } = parseProfile(db, body)
  ensure(
    target >=
      db.count(
        "SELECT count(*) n FROM questions WHERE pid=? AND retiredAt IS NULL AND status IN ('confirmed','frozen')",
        pid,
      ),
    '合同数量不能小于已签认数',
  )
  // 隐藏的历史值不得因运营更新公开档案而被清空。
  if (protectedProfiles(db)) {
    const old = JSON.parse(
      db.one<{ profile: string }>('SELECT profile FROM projects WHERE id=?', pid).profile,
    )
    profile.contact = old.contact || ''
    profile.contract = old.contract || ''
  }
  db.run(
    'UPDATE projects SET name=?,target=?,profile=?,updated=? WHERE id=?',
    name,
    target,
    json(profile),
    Date.now(),
    pid,
  )
  return pid
}
