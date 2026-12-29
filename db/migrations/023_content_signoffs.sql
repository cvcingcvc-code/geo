-- 客户在首次采样前为内容生产单独选定平台。无此记录的历史轮次仍按四平台规则处理。
CREATE TABLE content_signoffs (
  rid TEXT PRIMARY KEY REFERENCES rounds(id) ON DELETE CASCADE,
  pid TEXT NOT NULL REFERENCES projects(id),
  platform TEXT NOT NULL CHECK(platform IN ('doubao','qwen','yuanbao','deepseek')),
  bank TEXT NOT NULL REFERENCES banks(id),
  signature TEXT NOT NULL,
  version TEXT NOT NULL CHECK(version='content-v1'),
  signer TEXT NOT NULL REFERENCES users(id),
  signed INTEGER NOT NULL
) STRICT;
CREATE INDEX content_signoffs_project ON content_signoffs(pid,rid);
