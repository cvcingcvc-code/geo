-- 每个文件只属于一个环境，演示与正式实例永远不共用数据库。
CREATE TABLE realm (name TEXT PRIMARY KEY CHECK(name IN ('demo','live'))) STRICT;
CREATE TABLE users (
 id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
 displayName TEXT NOT NULL, password TEXT, admin INTEGER NOT NULL DEFAULT 0,
 active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
 hash TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES users, expires INTEGER NOT NULL
) STRICT;
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE TABLE projects (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, target INTEGER NOT NULL CHECK(target BETWEEN 1 AND 2000),
 profile TEXT NOT NULL CHECK(json_valid(profile)), created INTEGER NOT NULL, updated INTEGER NOT NULL
) STRICT;
CREATE TABLE members (
 pid TEXT NOT NULL REFERENCES projects, uid TEXT NOT NULL REFERENCES users,
 role TEXT NOT NULL CHECK(role IN ('operator','reviewer','customer')), PRIMARY KEY(pid,uid)
) STRICT;
CREATE TABLE audit (
 seq INTEGER PRIMARY KEY, pid TEXT REFERENCES projects, uid TEXT REFERENCES users, action TEXT NOT NULL,
 ref TEXT NOT NULL, created INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_project ON audit(pid,seq DESC);
CREATE TABLE receipts (
 uid TEXT NOT NULL REFERENCES users, pid TEXT NOT NULL, request TEXT NOT NULL, action TEXT NOT NULL,
 result TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(uid,pid,request)
) STRICT;
CREATE TABLE materials (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, kind TEXT NOT NULL,
 category TEXT NOT NULL, locator TEXT NOT NULL, occurred INTEGER NOT NULL, created INTEGER NOT NULL,
 unit TEXT NOT NULL, dedup TEXT NOT NULL, content TEXT NOT NULL, permission TEXT NOT NULL,
 fingerprint TEXT NOT NULL, author TEXT NOT NULL REFERENCES users,
 UNIQUE(pid,kind,fingerprint)
) STRICT;
CREATE TABLE facts (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, material TEXT NOT NULL REFERENCES materials,
 label TEXT NOT NULL, content TEXT NOT NULL, version INTEGER NOT NULL, expires INTEGER NOT NULL,
 publishable INTEGER NOT NULL, reviewer TEXT REFERENCES users, reviewed INTEGER,
 created INTEGER NOT NULL, author TEXT NOT NULL REFERENCES users, UNIQUE(pid,label,version)
) STRICT;
CREATE TABLE questions (
 pid TEXT NOT NULL REFERENCES projects, qid TEXT NOT NULL, text TEXT NOT NULL, topic TEXT NOT NULL,
 kind TEXT NOT NULL, audience TEXT NOT NULL, intent TEXT NOT NULL, keyword TEXT NOT NULL,
 original TEXT NOT NULL, priority INTEGER, signature TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('candidate','pending','ready','confirmed','frozen','variant','excluded')),
 parent TEXT, reason TEXT NOT NULL DEFAULT '', demand TEXT REFERENCES materials,
 checkedBy TEXT REFERENCES users, confirmedBy TEXT REFERENCES users, confirmedAt INTEGER,
 created INTEGER NOT NULL, PRIMARY KEY(pid,qid), FOREIGN KEY(pid,parent) REFERENCES questions(pid,qid)
) STRICT;
CREATE INDEX question_signatures ON questions(pid,signature);
CREATE TABLE question_history (
 id INTEGER PRIMARY KEY, pid TEXT NOT NULL, qid TEXT NOT NULL, action TEXT NOT NULL, reason TEXT NOT NULL,
 uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL, FOREIGN KEY(pid,qid) REFERENCES questions(pid,qid)
) STRICT;
CREATE TABLE rules (
 pid TEXT NOT NULL REFERENCES projects, entry TEXT NOT NULL, platform TEXT NOT NULL, config TEXT NOT NULL,
 updated INTEGER NOT NULL, uid TEXT NOT NULL REFERENCES users, PRIMARY KEY(pid,entry,platform)
) STRICT;
CREATE TABLE banks (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, version INTEGER NOT NULL, scope TEXT NOT NULL,
 target INTEGER NOT NULL, entity TEXT NOT NULL, fingerprint TEXT NOT NULL, created INTEGER NOT NULL,
 UNIQUE(pid,version), UNIQUE(pid,fingerprint)
) STRICT;
CREATE TABLE items (
 bank TEXT NOT NULL REFERENCES banks, pid TEXT NOT NULL, qid TEXT NOT NULL, text TEXT NOT NULL,
 topic TEXT NOT NULL, kind TEXT NOT NULL, demand TEXT REFERENCES materials, confirmedAt INTEGER, confirmedBy TEXT REFERENCES users,
 PRIMARY KEY(bank,qid), FOREIGN KEY(pid,qid) REFERENCES questions(pid,qid)
) STRICT;
CREATE TABLE rounds (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, bank TEXT NOT NULL REFERENCES banks, no INTEGER NOT NULL,
 entry TEXT NOT NULL CHECK(entry IN ('demo','app','web','api')), scope TEXT NOT NULL, label TEXT NOT NULL,
 config TEXT NOT NULL, signature TEXT NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL,
 created INTEGER NOT NULL, sealed INTEGER, createdBy TEXT NOT NULL REFERENCES users,
 UNIQUE(pid,no)
) STRICT;
CREATE UNIQUE INDEX one_open ON rounds(pid,entry,scope) WHERE sealed IS NULL;
CREATE TABLE cells (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, rid TEXT NOT NULL REFERENCES rounds,
 bank TEXT NOT NULL, qid TEXT NOT NULL, platform TEXT NOT NULL CHECK(platform IN ('doubao','qwen','yuanbao','deepseek')),
 observation INTEGER NOT NULL DEFAULT 1, verdict TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK(verdict IN ('HIT','MISS','UNKNOWN')),
 reason TEXT NOT NULL DEFAULT '尚未检测', selected TEXT, risk INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
 FOREIGN KEY(bank,qid) REFERENCES items(bank,qid), UNIQUE(rid,qid,platform,observation)
) STRICT;
CREATE INDEX cells_tenant ON cells(pid,rid,qid);
CREATE TABLE attempts (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, cell TEXT NOT NULL REFERENCES cells,
 seq INTEGER NOT NULL, channel TEXT NOT NULL, verdict TEXT NOT NULL, reason TEXT NOT NULL, risk INTEGER NOT NULL,
 proof TEXT, policy TEXT NOT NULL, digest TEXT, observed INTEGER NOT NULL, created INTEGER NOT NULL,
 expires INTEGER NOT NULL, author TEXT NOT NULL REFERENCES users, purged INTEGER, UNIQUE(cell,seq)
) STRICT;
CREATE INDEX expiry ON attempts(expires) WHERE purged IS NULL;
CREATE TABLE attachments (
 attempt TEXT PRIMARY KEY REFERENCES attempts, pid TEXT NOT NULL REFERENCES projects, mime TEXT NOT NULL, bytes BLOB NOT NULL
) STRICT;
CREATE TABLE revisions (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, attempt TEXT NOT NULL REFERENCES attempts,
 previous TEXT NOT NULL, verdict TEXT NOT NULL, reason TEXT NOT NULL, uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL
) STRICT;
CREATE TABLE draws (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, rid TEXT NOT NULL REFERENCES rounds, seed TEXT NOT NULL,
 qids TEXT NOT NULL, uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL
) STRICT;
CREATE TABLE feedback (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, cell TEXT NOT NULL REFERENCES cells, uid TEXT NOT NULL REFERENCES users,
 detail TEXT NOT NULL, checked INTEGER NOT NULL, created INTEGER NOT NULL, resolution TEXT, resolvedBy TEXT REFERENCES users, resolved INTEGER
) STRICT;
CREATE TABLE reports (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, rid TEXT NOT NULL UNIQUE REFERENCES rounds,
 manifest TEXT NOT NULL, digest TEXT NOT NULL, uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL
) STRICT;
CREATE TABLE shares (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, report TEXT NOT NULL REFERENCES reports,
 expires INTEGER NOT NULL, revoked INTEGER, uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL
) STRICT;
