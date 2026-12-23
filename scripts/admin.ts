import { createAccount } from '../server/auth'
import { Store, ensure } from '../server/db'
const db = new Store('live')
try {
  const password = process.env.GEO_ADMIN_PASSWORD
  ensure(password, '仅在当前终端设置 GEO_ADMIN_PASSWORD（至少 12 字符），勿写入仓库。')
  const user = await createAccount(db, process.argv[2] || 'admin', '平台管理员', password, true)
  console.log('管理员已建立', user.username)
} finally {
  db.close()
}
