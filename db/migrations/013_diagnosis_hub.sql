-- 品牌诊断延伸能力：监测频率计划（仅记录计划，不触发付费调用）与本地咨询线索登记（仅本地留存，不外发）。
CREATE TABLE diagnosis_schedules (
  pid TEXT PRIMARY KEY REFERENCES projects,
  frequency TEXT NOT NULL CHECK(frequency IN ('manual', 'weekly', 'biweekly', 'monthly')),
  note TEXT NOT NULL DEFAULT '',
  uid TEXT NOT NULL REFERENCES users,
  updated INTEGER NOT NULL
) STRICT;

CREATE TABLE consultation_leads (
  id TEXT PRIMARY KEY,
  pid TEXT NOT NULL REFERENCES projects,
  contact TEXT NOT NULL,
  company TEXT NOT NULL,
  phone TEXT NOT NULL,
  tier TEXT NOT NULL CHECK(tier IN ('standard', 'flagship', 'custom')),
  note TEXT NOT NULL DEFAULT '',
  uid TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_consultation_leads_pid_created ON consultation_leads(pid, created DESC);
