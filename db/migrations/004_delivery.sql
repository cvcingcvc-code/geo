CREATE TABLE channels (
 id TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES projects,name TEXT NOT NULL,domain TEXT NOT NULL,
 note TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,uid TEXT NOT NULL REFERENCES users,created INTEGER NOT NULL,
 UNIQUE(pid,name)
) STRICT;
CREATE TABLE release_checks (
 id TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES projects,release TEXT NOT NULL REFERENCES releases,
 result TEXT NOT NULL,note TEXT NOT NULL,created INTEGER NOT NULL,uid TEXT NOT NULL REFERENCES users
) STRICT;
CREATE TABLE corrections (
 id TEXT PRIMARY KEY,pid TEXT NOT NULL REFERENCES projects,cell TEXT NOT NULL REFERENCES cells,
 note TEXT NOT NULL,fact TEXT REFERENCES facts,uid TEXT NOT NULL REFERENCES users,created INTEGER NOT NULL,
 resolution TEXT,resolved INTEGER,reviewer TEXT REFERENCES users
) STRICT;
CREATE INDEX content_decision ON decisions(pid,rid,qid);
CREATE INDEX section_by_decision ON sections(decision);
CREATE INDEX article_version ON versions(pid,article,version);
CREATE INDEX releases_project ON releases(pid,verified);
