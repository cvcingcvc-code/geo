CREATE TABLE delivery_runs (
 id TEXT PRIMARY KEY, pid TEXT NOT NULL REFERENCES projects, rid TEXT NOT NULL REFERENCES rounds,
 entry TEXT NOT NULL, period TEXT NOT NULL CHECK(period IN ('day','week','month','service')),
 cutoff INTEGER NOT NULL, due INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('summarized','building','ready','failed')),
 owner TEXT NOT NULL REFERENCES users, summary TEXT NOT NULL CHECK(json_valid(summary)),
 attempts INTEGER NOT NULL DEFAULT 0, lease TEXT, digest TEXT, fingerprint TEXT,
 note TEXT NOT NULL DEFAULT '', UNIQUE(pid, entry, period, cutoff)
) STRICT;
CREATE INDEX delivery_ready ON delivery_runs(status,due);
CREATE INDEX delivery_tenant ON delivery_runs(pid,updated DESC);
CREATE TABLE delivery_packets (
 id TEXT PRIMARY KEY REFERENCES delivery_runs, payload BLOB NOT NULL
) STRICT;
CREATE TABLE worker_health (
 name TEXT PRIMARY KEY, heartbeat INTEGER NOT NULL, note TEXT NOT NULL DEFAULT ''
) STRICT;
