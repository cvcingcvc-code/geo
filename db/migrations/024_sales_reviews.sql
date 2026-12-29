-- 只记录平台管理员审核结论，不保存电话、客户自由文本或资金凭证。
CREATE TABLE sales_reviews (
  pid TEXT NOT NULL REFERENCES projects,
  kind TEXT NOT NULL CHECK(kind IN ('order','expiry')),
  item TEXT NOT NULL,
  basis TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),
  decision TEXT NOT NULL,
  actor TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL,
  PRIMARY KEY(pid,kind,item,basis,revision),
  CHECK((kind='order' AND decision IN ('续费','其他付款')) OR
        (kind='expiry' AND decision IN ('流失','重新联系')))
) STRICT;
CREATE INDEX sales_paid_history ON billing_orders(pid,paid_at) WHERE status='paid';
