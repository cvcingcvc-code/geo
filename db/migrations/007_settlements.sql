-- 单次预占与人工核实的账单分离，保留完整的不可重放记录。
CREATE TABLE settlements (
 job TEXT PRIMARY KEY REFERENCES costs(job), pid TEXT NOT NULL REFERENCES projects,
 cents INTEGER NOT NULL CHECK(cents>=0), reference TEXT NOT NULL,
 uid TEXT NOT NULL REFERENCES users, created INTEGER NOT NULL
) STRICT;
CREATE INDEX bill_project ON settlements(pid,created);
CREATE INDEX jobs_cell ON jobs(cell);
