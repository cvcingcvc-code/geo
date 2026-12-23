import { Store } from '../server/db'
import { seedDemo } from '../server/demo'
import { dashboard } from '../server/services/rounds'
import { access, demoAccounts, projects } from '../server/auth'
const db = new Store('demo')
try {
  seedDemo(db)
  const user = demoAccounts(db).customer
  const demo = projects(db, user)[0]
  console.log('演示项目', demo.name, dashboard(access(db, user, demo.id), 'demo').summary)
} finally {
  db.close()
}
