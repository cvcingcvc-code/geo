-- 公开入口单独建表，不复用企业成员会话或正式监测轮次。
CREATE TABLE quick_visits (
  visitorHash TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX quick_visit_expiry ON quick_visits(expires);

CREATE TABLE quick_tasks (
  id TEXT PRIMARY KEY,
  visitorHash TEXT NOT NULL REFERENCES quick_visits(visitorHash) ON DELETE CASCADE,
  dedup TEXT NOT NULL,
  profile TEXT NOT NULL,
  questions TEXT NOT NULL,
  answers TEXT NOT NULL DEFAULT '[]',
  state TEXT NOT NULL CHECK(state IN ('queued','running','partial','complete','failed','review')),
  valid INTEGER NOT NULL DEFAULT 0 CHECK(valid BETWEEN 0 AND 3),
  note TEXT NOT NULL,
  notice TEXT NOT NULL,
  policy TEXT NOT NULL,
  model TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  claim TEXT,
  started INTEGER,
  UNIQUE(visitorHash,dedup)
) STRICT;
CREATE INDEX quick_queue ON quick_tasks(state,created);
CREATE INDEX quick_expiry ON quick_tasks(expires);

-- 预算记录无名称、访客标识、联系方式或原始回答。删除报告不得恢复当日配额。
CREATE TABLE quick_attempts (
  id TEXT PRIMARY KEY,
  taskId TEXT NOT NULL,
  created INTEGER NOT NULL,
  cents INTEGER NOT NULL CHECK(cents > 0),
  status TEXT NOT NULL CHECK(status IN ('reserved','returned','uncertain'))
) STRICT;
CREATE INDEX quick_attempt_time ON quick_attempts(created);
CREATE TABLE quick_quota (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires INTEGER NOT NULL
) STRICT;
CREATE TABLE quick_salt (
  dayStart INTEGER PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;
