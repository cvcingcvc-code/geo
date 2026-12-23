-- 仅在演示管理员主动启动时为该演示库创建一个可复用的合成项目。
CREATE TABLE showcase_projects (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  pid TEXT NOT NULL UNIQUE REFERENCES projects,
  created INTEGER NOT NULL
) STRICT;
