import { profileSchema, type Project } from '../../shared/project'
import { operations, projects, audit, demoAccounts, type User, type Ctx } from '../auth'
import { Store, ensure, uid, json } from '../db'

export function createProject(db: Store, user: User, body: unknown) {
  ensure(
    user.admin || projects(db, user).some((x) => x.role === 'operator'),
    '仅管理员和运营可以建项目',
    403,
  )
  const { name, target, ...profile } = profileSchema.parse(body)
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
  return { ...JSON.parse(profile), ...row }
}
export function saveProject(ctx: Ctx, body: unknown) {
  operations(ctx)
  const { pid, db } = ctx
  const { name, target, ...profile } = profileSchema.parse(body)
  ensure(
    target >=
      db.count(
        "SELECT count(*) n FROM questions WHERE pid=? AND retiredAt IS NULL AND status IN ('confirmed','frozen')",
        pid,
      ),
    '合同数量不能小于已签认数',
  )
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
