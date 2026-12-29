-- 旧证据、账单和轮次不重写。独立的全站开关和公开采样预占。
CREATE TABLE spending_guard (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  paused INTEGER NOT NULL CHECK(paused IN (0,1)),
  updated INTEGER NOT NULL
) STRICT;
INSERT INTO spending_guard VALUES(1,0,0);
CREATE TABLE public_costs (
  call TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents>0),
  created INTEGER NOT NULL, actual INTEGER CHECK(actual>=0), settled INTEGER, operator TEXT REFERENCES users(id)
) STRICT;
CREATE INDEX public_costs_day ON public_costs(created);
CREATE INDEX internal_costs_day ON costs(created);
