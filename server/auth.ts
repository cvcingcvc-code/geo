import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { roles, required, type Role } from '../shared/project'
import { Store, ensure, uid, sha, day } from './db'
export type User = { id: string; username: string; displayName: string; admin: number }
export interface Ctx {
  db: Store
  pid: string
  user: User
  role: Role
}
const userFields = 'id,username,displayName,admin'
const usernameSchema = required(64).regex(
  /^[A-Za-z0-9@._+-]{3,64}$/,
  '账号请用 3 到 64 位字母、数字或 @._+-',
)
const passwordSchema = z.string().min(12, '密码至少 12 个字符').max(200)
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 }, (err, hash) =>
      err ? reject(err) : resolve(hash),
    )
  })
export async function encoded(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(passwordSchema.parse(password), salt)).toString('hex')
}
export function insertUser(
  db: Store,
  username: string,
  displayName: string,
  password: string | null,
  admin = false,
) {
  const user = {
    id: uid('u'),
    username: usernameSchema.parse(username),
    displayName: required(64).parse(displayName),
    admin: Number(admin),
  }
  ensure(!db.get('SELECT 1 FROM users WHERE username=?', user.username), '账号已存在，请更换账号', 409)
  db.run(
    'INSERT INTO users(id,username,displayName,password,admin,created) VALUES(?,?,?,?,?,?)',
    user.id,
    user.username,
    user.displayName,
    password,
    user.admin,
    Date.now(),
  )
  return user
}
export async function createAccount(
  db: Store,
  username: string,
  displayName: string,
  password: string,
  admin = false,
) {
  return insertUser(db, username, displayName, await encoded(password), admin)
}
export function demoAccounts(db: Store) {
  ensure(db.realm === 'demo', '此功能仅供演示', 403)
  const users = {} as Record<Role, User>
  for (const role of Object.keys(roles) as Role[]) {
    const username = 'demo.' + role
    users[role] =
      db.get<User>('SELECT ' + userFields + ' FROM users WHERE username=?', username) ??
      insertUser(db, username, '演示' + roles[role], null, role === 'admin')
  }
  return users
}
export function audit(db: Store, pid: string | null, uid: string, action: string, ref = '') {
  db.run(
    'INSERT INTO audit(pid,uid,action,ref,created) VALUES (?,?,?,?,?)',
    pid,
    uid,
    action,
    ref,
    Date.now(),
  )
}
export async function login(db: Store, body: unknown) {
  let user: User
  if (db.realm === 'demo') {
    const { role } = z.object({ role: z.enum(['admin', 'operator', 'reviewer', 'customer']) }).parse(body)
    user = demoAccounts(db)[role]
  } else {
    const { username, password } = z
      .object({ username: usernameSchema, password: z.string().min(1).max(200) })
      .parse(body)
    const account = db.get<User & { password: string }>(
      'SELECT ' + userFields + ',password FROM users WHERE username=? AND active=1',
      username,
    )
    const [salt, hash] = (account?.password || ':').split(':')
    const value = await derive(password, salt || 'no-account')
    ensure(account && hash && timingSafeEqual(value, Buffer.from(hash, 'hex')), '账号或密码不正确', 401)
    ensure(
      db.get('SELECT 1 FROM users WHERE id=? AND password=? AND active=1', account.id, account.password),
      '账号或密码已变更，请重新登录',
      401,
    )
    user = account
  }
  const token = db.realm + '.' + randomBytes(32).toString('base64url')
  db.run('DELETE FROM sessions WHERE expires<=?', Date.now())
  db.run('INSERT INTO sessions VALUES (?,?,?)', sha(token), user.id, Date.now() + day / 2)
  audit(db, null, user.id, '登录')
  return token
}
export function sessionUser(db: Store, token: string) {
  return db.get<User>(
    'SELECT ' +
      userFields +
      ' FROM users WHERE active=1 AND id=(SELECT uid FROM sessions WHERE hash=? AND expires>?)',
    sha(token),
    Date.now(),
  )
}
export function logout(db: Store, token: string) {
  db.run('DELETE FROM sessions WHERE hash=?', sha(token))
}
export function projects(db: Store, user: User) {
  return db.all<{ id: string; name: string; target: number; role: Role }>(
    `SELECT p.id,p.name,p.target,CASE WHEN ?=1 OR EXISTS(
    SELECT 1 FROM project_admins a WHERE a.pid=p.id AND a.uid=m.uid AND m.role='operator'
  ) THEN 'admin' ELSE m.role END AS role FROM projects p
 LEFT JOIN members m ON p.id=m.pid AND m.uid=? WHERE ?=1 OR m.uid IS NOT NULL ORDER BY p.created,p.rowid`,
    user.admin,
    user.id,
    user.admin,
  )
}
export function access(db: Store, user: User, pid: string): Ctx {
  const item = projects(db, user).find((p) => p.id === pid)
  ensure(item, '项目不存在或没有访问权限', 404)
  return { db, pid, user, role: item.role }
}
export function allow(ctx: Ctx, ...allowed: Role[]) {
  ensure(allowed.includes(ctx.role), '当前身份无权执行此操作', 403)
}
export const operations = (ctx: Ctx) => allow(ctx, 'admin', 'operator')
export const review = (ctx: Ctx) => allow(ctx, 'reviewer', 'admin')
export const customer = (ctx: Ctx) => allow(ctx, 'customer')
export function memberList(ctx: Ctx) {
  const { db, pid } = ctx
  return ctx.role === 'admin'
    ? db.all<{ id: string; username: string; displayName: string; role: Role }>(
        `SELECT id,username,displayName,CASE WHEN EXISTS(
          SELECT 1 FROM project_admins a WHERE a.pid=m.pid AND a.uid=m.uid AND m.role='operator'
        ) THEN 'admin' ELSE role END role FROM users JOIN members m ON uid=id WHERE pid=?`,
        pid,
      )
    : []
}
export async function changePassword(db: Store, user: User, body: unknown) {
  ensure(db.realm === 'live', '演示账号不支持修改密码', 403)
  const { current, password } = z
    .object({ current: z.string().min(1).max(200), password: passwordSchema })
    .parse(body)
  ensure(current !== password, '新密码不能与原密码相同')
  const saved = db.one<{ password: string }>(
    'SELECT password FROM users WHERE id=? AND active=1 AND password IS NOT NULL',
    user.id,
  ).password
  const [salt, hash] = saved.split(':')
  ensure(timingSafeEqual(await derive(current, salt), Buffer.from(hash, 'hex')), '原密码不正确', 403)
  const updated = await encoded(password)
  db.transaction(() => {
    ensure(
      db.run('UPDATE users SET password=? WHERE id=? AND active=1 AND password=?', updated, user.id, saved)
        .changes,
      '账号已变更，请重新登录',
      409,
    )
    db.run('DELETE FROM sessions WHERE uid=?', user.id)
    audit(db, null, user.id, '修改登录密码')
  })
}
export async function enroll(ctx: Ctx, body: unknown) {
  allow(ctx, 'admin')
  ensure(ctx.db.realm === 'live', '演示库使用内置角色')
  const base = z.object({ username: usernameSchema, role: z.enum(['customer', 'operator', 'reviewer']) })
  const existing =
    z.object({ mode: z.enum(['new', 'existing']).default('new') }).parse(body).mode === 'existing'
  ensure(!existing || ctx.user.admin, '跨项目绑定已有账号须由平台管理员核实', 403)
  const data = base.parse(body)
  const newAccount = existing
    ? null
    : z.object({ displayName: required(64), password: passwordSchema }).parse(body)
  const password = newAccount ? await encoded(newAccount.password) : null
  const { db, pid } = ctx
  return db.transaction(() => {
    allow(access(db, ctx.user, pid), 'admin')
    const member = newAccount
      ? insertUser(db, data.username, newAccount.displayName, password)
      : db.one<User>(
          'SELECT ' + userFields + ' FROM users WHERE username=? AND admin=0 AND active=1',
          data.username,
        )
    ensure(
      !db.get('SELECT 1 FROM members WHERE pid=? AND uid=?', pid, member.id),
      '此账号已经是企业成员',
      409,
    )
    ensure(!db.get('SELECT 1 FROM sales_seats WHERE uid=?', member.id), '销售账号仅用于销售工作台', 403)
    db.run('INSERT INTO members VALUES (?,?,?)', pid, member.id, data.role)
    audit(
      db,
      pid,
      ctx.user.id,
      (existing ? '授权已有成员' : '创建成员') + ' · ' + roles[data.role],
      member.id,
    )
    return member.id
  })
}
export function delegate(ctx: Ctx, body: unknown) {
  const { db, pid, user } = ctx
  ensure(db.realm === 'live' && user.admin === 1, '仅平台管理员可授权企业管理员', 403)
  const { id, enabled } = z.object({ id: required(), enabled: z.boolean() }).strict().parse(body)
  db.transaction(() => {
    ensure(
      db.get("SELECT 1 FROM members WHERE pid=? AND uid=? AND role='operator'", pid, id),
      '请选择本企业运营',
    )
    if (enabled)
      db.run('INSERT OR IGNORE INTO project_admins VALUES(?,?,?,?)', pid, id, user.id, Date.now())
    else db.run('DELETE FROM project_admins WHERE pid=? AND uid=?', pid, id)
    db.run('DELETE FROM sessions WHERE uid=?', id)
    audit(db, pid, user.id, enabled ? '设为企业管理员' : '解除企业管理员', id)
  })
  return id
}
export function revoke(ctx: Ctx, body: unknown) {
  allow(ctx, 'admin')
  const { db, pid } = ctx
  ensure(db.realm === 'live', '演示库使用内置角色')
  const { id } = z.object({ id: required() }).parse(body)
  ensure(
    ctx.user.admin || !db.get('SELECT 1 FROM project_admins WHERE pid=? AND uid=?', pid, id),
    '请由平台管理员解除该授权',
    403,
  )
  ensure(db.run('DELETE FROM members WHERE pid=? AND uid=?', pid, id).changes, '成员不存在', 404)
  db.run('DELETE FROM sessions WHERE uid=?', id)
  return id
}
