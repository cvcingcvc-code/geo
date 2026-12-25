-- 核心能力持久化：咨询线索跟进状态、官网 GEO 自检历史记录、人工采样解析草稿。
ALTER TABLE consultation_leads ADD COLUMN status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'contacted', 'pilot', 'won', 'closed'));
ALTER TABLE consultation_leads ADD COLUMN follow_note TEXT NOT NULL DEFAULT '';
ALTER TABLE consultation_leads ADD COLUMN updated INTEGER NOT NULL DEFAULT 0;

CREATE TABLE website_audits (
  id TEXT PRIMARY KEY,
  pid TEXT NOT NULL REFERENCES projects,
  url TEXT NOT NULL,
  passed INTEGER NOT NULL,
  total INTEGER NOT NULL,
  blocked INTEGER NOT NULL DEFAULT 0,
  summary TEXT NOT NULL,
  items TEXT NOT NULL,
  uid TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL
) STRICT;

CREATE INDEX idx_website_audits_pid_created ON website_audits(pid, created DESC);

CREATE TABLE sampling_drafts (
  id TEXT PRIMARY KEY,
  pid TEXT NOT NULL REFERENCES projects,
  qid TEXT NOT NULL,
  platform TEXT NOT NULL CHECK(platform IN ('doubao', 'qwen', 'yuanbao', 'deepseek')),
  raw_text TEXT NOT NULL,
  cleaned_body TEXT NOT NULL,
  citations TEXT NOT NULL,
  suggested_verdict TEXT NOT NULL CHECK(suggested_verdict IN ('HIT', 'MISS', 'UNKNOWN')),
  official_cited INTEGER NOT NULL DEFAULT 0,
  competitors TEXT NOT NULL DEFAULT '[]',
  uid TEXT NOT NULL REFERENCES users,
  updated INTEGER NOT NULL
) STRICT;

CREATE UNIQUE INDEX idx_sampling_drafts_pid_qid_platform ON sampling_drafts(pid, qid, platform);
