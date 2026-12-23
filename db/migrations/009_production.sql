-- 选题、成稿与实际发布分别留痕。候选题不要求有检测轮，也不能作为已签认问题。
CREATE TABLE production_batches (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, source TEXT NOT NULL,
 rid TEXT REFERENCES rounds, requested INTEGER NOT NULL CHECK(requested BETWEEN 1 AND 500),
 owner TEXT NOT NULL, channel TEXT NOT NULL, format TEXT NOT NULL,
 start INTEGER NOT NULL, days INTEGER NOT NULL, uid TEXT NOT NULL REFERENCES users,
 created INTEGER NOT NULL, UNIQUE(pid,id)
) STRICT;
CREATE TABLE production_items (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, batch TEXT NOT NULL,
 position INTEGER NOT NULL, qid TEXT NOT NULL, title TEXT NOT NULL, plan TEXT NOT NULL,
 owner TEXT NOT NULL, scheduled INTEGER NOT NULL, article TEXT REFERENCES articles,
 reason TEXT NOT NULL, updated INTEGER NOT NULL, UNIQUE(batch,qid), UNIQUE(pid,article),
 FOREIGN KEY(pid,batch) REFERENCES production_batches(pid,id),
 FOREIGN KEY(pid,qid) REFERENCES questions(pid,qid)
) STRICT;
CREATE INDEX production_by_project ON production_items(pid,batch,position);
CREATE INDEX production_by_date ON production_items(pid,scheduled);

-- 自动建轮需由运营选择，官方 API 另需管理员明确的每轮费用授权。默认不启用。
CREATE TABLE retest_dispatches (
 reminder TEXT PRIMARY KEY REFERENCES reminders, pid TEXT NOT NULL REFERENCES projects,
 uid TEXT NOT NULL REFERENCES users, api INTEGER NOT NULL CHECK(api IN (0,1)),
 maxCalls INTEGER NOT NULL, maxCents INTEGER NOT NULL, state TEXT NOT NULL,
 rid TEXT REFERENCES rounds, note TEXT NOT NULL, updated INTEGER NOT NULL,
 CHECK(state IN ('scheduled','paused','started','blocked','completed'))
) STRICT;
CREATE INDEX retest_by_status ON retest_dispatches(state,pid);
CREATE INDEX reminders_due ON reminders(due) WHERE completedRound IS NULL;
