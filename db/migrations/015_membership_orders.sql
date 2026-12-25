-- 会员权益与本地订单/对公收款核销（不调用未授权第三方支付网关，支持后续扩展官方支付渠道）。
CREATE TABLE project_memberships (
  pid TEXT PRIMARY KEY REFERENCES projects,
  tier TEXT NOT NULL CHECK(tier IN ('trial', 'standard', 'flagship')),
  status TEXT NOT NULL CHECK(status IN ('active', 'expired', 'suspended')),
  question_limit INTEGER NOT NULL,
  competitor_limit INTEGER NOT NULL,
  brand_limit INTEGER NOT NULL DEFAULT 1,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL REFERENCES users,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE billing_orders (
  id TEXT PRIMARY KEY,
  pid TEXT NOT NULL REFERENCES projects,
  tier TEXT NOT NULL CHECK(tier IN ('trial', 'standard', 'flagship')),
  months INTEGER NOT NULL CHECK(months IN (1, 3, 12, 24)),
  amount_fen INTEGER NOT NULL DEFAULT 0 CHECK(amount_fen >= 0),
  currency TEXT NOT NULL DEFAULT 'CNY',
  payment_channel TEXT NOT NULL CHECK(payment_channel IN ('offline_contract', 'wechat_pending', 'alipay_pending')),
  status TEXT NOT NULL CHECK(status IN ('pending_payment', 'paid', 'cancelled', 'refunded')),
  contract_ref TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users,
  created_at INTEGER NOT NULL,
  paid_by TEXT,
  paid_at INTEGER
) STRICT;

CREATE INDEX idx_billing_orders_pid_created ON billing_orders(pid, created_at DESC);
