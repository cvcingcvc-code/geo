CREATE TABLE entry_consents (
 pid TEXT NOT NULL, qid TEXT NOT NULL, entry TEXT NOT NULL CHECK(entry IN ('demo','app','web','api')),
 uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL, PRIMARY KEY(pid,qid,entry),
 FOREIGN KEY(pid,qid) REFERENCES questions(pid,qid)
) STRICT;
-- 早期本地演示没有其他入口，正式历史不推断授权。
INSERT INTO entry_consents(pid,qid,entry,uid,created)
 SELECT pid,qid,'demo',confirmedBy,confirmedAt FROM questions WHERE confirmedBy IS NOT NULL AND EXISTS(SELECT 1 FROM realm WHERE name='demo');
CREATE INDEX revisions_attempt ON revisions(attempt);
CREATE INDEX attempts_tenant ON attempts(pid,cell);
