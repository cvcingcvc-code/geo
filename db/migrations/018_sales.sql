-- 正式网站咨询与演示、旧项目线索隔离。仅新数据，旧表不重写。
CREATE TABLE sales_seats (
  uid TEXT PRIMARY KEY REFERENCES users,
  created INTEGER NOT NULL,
  disabled INTEGER
) STRICT;
CREATE TRIGGER sales_seat_separation BEFORE INSERT ON members
WHEN EXISTS(SELECT 1 FROM sales_seats WHERE uid=NEW.uid)
BEGIN
  SELECT RAISE(ABORT,'dedicated sales account');
END;

-- 访客任务在原库清理后，此处仅留申请人单独同意的复核资料。
CREATE TABLE sales_leads (
  id TEXT PRIMARY KEY,
  task TEXT NOT NULL,
  visitor TEXT NOT NULL,
  company TEXT NOT NULL,
  channel TEXT NOT NULL,
  contact TEXT NOT NULL,
  match_key TEXT NOT NULL,
  masked TEXT NOT NULL,
  notice TEXT NOT NULL,
  purpose TEXT NOT NULL,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  owner TEXT REFERENCES sales_seats,
  stage TEXT NOT NULL DEFAULT '新增线索',
  reminder INTEGER,
  order_id TEXT UNIQUE REFERENCES billing_orders,
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE(task,visitor)
) STRICT;
CREATE INDEX sales_expiry ON sales_leads(expires);
CREATE INDEX sales_owner_due ON sales_leads(owner,reminder,created);
CREATE INDEX sales_match ON sales_leads(match_key);
CREATE INDEX sales_created ON sales_leads(created);

CREATE TABLE sales_notes (
  seq INTEGER PRIMARY KEY,
  lead TEXT NOT NULL REFERENCES sales_leads ON DELETE CASCADE,
  author TEXT NOT NULL REFERENCES users,
  stage TEXT NOT NULL,
  body TEXT NOT NULL,
  created INTEGER NOT NULL
) STRICT;
CREATE INDEX sales_history ON sales_notes(lead,seq);

-- 仅记录已完成核对的服务成本和退款凭证，不从这里修改收款或发起银行退款。
CREATE TABLE sales_accounts (
  order_id TEXT PRIMARY KEY REFERENCES billing_orders,
  service_fen INTEGER CHECK(service_fen >= 0),
  refund_ref TEXT UNIQUE,
  operator TEXT NOT NULL REFERENCES users,
  updated INTEGER NOT NULL
) STRICT;
