import { Store, demoEnabled } from './db'
for (const realm of ['live', 'demo'] as const) {
  if (realm === 'demo' && !demoEnabled()) continue
  const db = new Store(realm)
  console.info(realm, db.all('SELECT name FROM migrations'), db.get('PRAGMA integrity_check'))
  db.close()
}
