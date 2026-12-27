-- 每次客户确认均追加一行。保持同一毫秒内提交的先后顺序，操作人由命令审计记录。
CREATE TABLE customer_outcomes (
  seq INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  pid TEXT NOT NULL REFERENCES projects,
  start TEXT NOT NULL,
  period TEXT NOT NULL CHECK(period IN ('before', 'current')),
  days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 30 AND (period = 'current' OR days = 30)),
  visits INTEGER CHECK(visits >= 0),
  inquiries INTEGER CHECK(inquiries >= 0),
  deals INTEGER CHECK(deals >= 0),
  source TEXT NOT NULL CHECK(source IN ('analytics', 'crm', 'both')),
  created INTEGER NOT NULL,
  CHECK(visits IS NOT NULL OR inquiries IS NOT NULL),
  CHECK(deals IS NULL OR (inquiries IS NOT NULL AND deals <= inquiries)),
  CHECK(source <> 'crm' OR visits IS NULL),
  CHECK(source <> 'analytics' OR inquiries IS NULL)
) STRICT;

CREATE INDEX customer_outcomes_latest ON customer_outcomes(pid, start, period, seq DESC);
