-- 仅存核账所需最少元数据，与原始回答、手机号、请求内容和授权头隔离。
CREATE TABLE supplier_receipts (
  call TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  origin TEXT NOT NULL CHECK(origin IN ('检测','生成','初查')),
  simulated INTEGER NOT NULL CHECK(simulated IN (0,1)),
  http INTEGER NOT NULL,
  reference TEXT,
  inputs INTEGER,
  outputs INTEGER,
  created INTEGER NOT NULL
) STRICT;
CREATE INDEX supplier_receipts_recent ON supplier_receipts(created);
