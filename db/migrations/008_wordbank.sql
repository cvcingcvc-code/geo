-- 每批记住原始编号清单；批改另存可追溯差异，不重写已经冻结的词单与签认。
CREATE TABLE wordbank_batches (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects,
 version INTEGER NOT NULL, kind TEXT NOT NULL, uid TEXT NOT NULL REFERENCES users,
 created INTEGER NOT NULL, added INTEGER NOT NULL, merged INTEGER NOT NULL, blocked INTEGER NOT NULL,
 skipped INTEGER NOT NULL, qids TEXT NOT NULL CHECK(json_valid(qids)),
 detail TEXT NOT NULL CHECK(json_valid(detail)), UNIQUE(pid,version)
) STRICT;
-- 单例仅由演示库中的专项命令建立，避免重复点击或多位运营重复创建。
CREATE TABLE career_spaces (
 pid TEXT PRIMARY KEY REFERENCES projects,
 singleton INTEGER NOT NULL UNIQUE CHECK(singleton=1), rid TEXT NOT NULL REFERENCES rounds,
 high TEXT NOT NULL CHECK(json_valid(high)), focus TEXT NOT NULL CHECK(json_valid(focus)),
 started INTEGER NOT NULL
) STRICT;
CREATE TABLE career_plan (
 pid TEXT NOT NULL REFERENCES career_spaces, qid TEXT NOT NULL,
 day INTEGER NOT NULL CHECK(day BETWEEN 1 AND 30), title TEXT NOT NULL, channel TEXT NOT NULL,
 position INTEGER NOT NULL CHECK(position BETWEEN 1 AND 100),
 PRIMARY KEY(pid,position), UNIQUE(pid,qid), UNIQUE(pid,title),
 FOREIGN KEY(pid,qid) REFERENCES questions(pid,qid)
) STRICT;

