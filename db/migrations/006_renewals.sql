-- 合同变更不覆盖旧题，保留原签认、原题库和所有轮次。
ALTER TABLE questions ADD COLUMN retiredAt INTEGER;
CREATE TABLE renewals (
 id TEXT PRIMARY KEY,
 pid TEXT NOT NULL REFERENCES projects,
 original TEXT NOT NULL, replacement TEXT NOT NULL,
 contract TEXT NOT NULL REFERENCES materials,
 reason TEXT NOT NULL, entries TEXT NOT NULL CHECK(json_valid(entries)),
 status TEXT NOT NULL CHECK(status IN ('pending','accepted','rejected','withdrawn')),
 submittedBy TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL,
 repliedBy TEXT REFERENCES users, replied INTEGER, reply TEXT,
 FOREIGN KEY(pid,original) REFERENCES questions(pid,qid),
 FOREIGN KEY(pid,replacement) REFERENCES questions(pid,qid),
 CHECK(original<>replacement)
) STRICT;
CREATE UNIQUE INDEX renewal_old ON renewals(pid,original) WHERE status='pending';
CREATE UNIQUE INDEX renewal_new ON renewals(pid,replacement) WHERE status='pending';
CREATE VIEW active_consents AS
 SELECT e.pid,e.qid,e.entry,e.uid,e.created FROM entry_consents e
 JOIN questions q ON q.pid=e.pid AND q.qid=e.qid WHERE q.retiredAt IS NULL;
