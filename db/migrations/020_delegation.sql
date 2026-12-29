-- 企业管理员只能由平台管理员从本企业运营成员中指定，不修改既有角色与历史数据。
CREATE TABLE project_admins (
  pid TEXT NOT NULL, uid TEXT NOT NULL, granted_by TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL,
  PRIMARY KEY(pid,uid),
  FOREIGN KEY(pid,uid) REFERENCES members(pid,uid) ON DELETE CASCADE
) STRICT;
