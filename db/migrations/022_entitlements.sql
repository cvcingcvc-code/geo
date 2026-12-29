-- 仅新增合同配置版本与转单依据，不改写历史会员、订单或访问记录。
CREATE TABLE service_grants (
  pid TEXT NOT NULL REFERENCES projects,
  revision INTEGER NOT NULL,
  tier TEXT NOT NULL,
  starts INTEGER NOT NULL,
  ends INTEGER NOT NULL,
  detections INTEGER NOT NULL CHECK(detections >= 0),
  generations INTEGER NOT NULL CHECK(generations >= 0),
  models TEXT NOT NULL CHECK(json_valid(models)),
  downloads INTEGER NOT NULL CHECK(downloads IN (0,1)),
  approved_by TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL,
  PRIMARY KEY(pid,revision)
) STRICT;

CREATE TABLE sales_conversions (
  order_id TEXT PRIMARY KEY REFERENCES billing_orders,
  lead TEXT UNIQUE REFERENCES sales_leads ON DELETE SET NULL,
  pid TEXT NOT NULL REFERENCES projects,
  operator TEXT NOT NULL REFERENCES users,
  created INTEGER NOT NULL
) STRICT;

CREATE INDEX sales_conversions_project ON sales_conversions(pid,created);
CREATE INDEX paid_receipt_project ON billing_orders(pid,contract_ref);
