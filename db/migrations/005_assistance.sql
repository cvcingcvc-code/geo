CREATE TABLE suggestions (
 id TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES projects,job TEXT NOT NULL UNIQUE REFERENCES jobs,
 agent TEXT NOT NULL,ref TEXT NOT NULL,output TEXT NOT NULL,uid TEXT NOT NULL REFERENCES users,
 created INTEGER NOT NULL,applied TEXT
) STRICT;
CREATE INDEX jobs_project ON jobs(pid,status,started);
CREATE INDEX cost_project ON costs(pid,created);
CREATE INDEX cost_user ON costs(uid,created);
