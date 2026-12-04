-- MAMBA ROBOT — database migration 0001
-- Creates all Mamba Robot tables. Idempotent: safe to re-run.
-- Apply with:  psql "$DATABASE_URL" -f 0001_mamba_robot.sql
-- (Railway Postgres: run from a shell with DATABASE_URL set, e.g. `railway run psql ...`
--  or via the Railway dashboard's Postgres query tab.)
--
-- HONESTY RULE: no live execution provider is configured. Mamba trades are
-- recorded as trade intents with execution_status =
-- 'awaiting_live_execution_configuration'. opening_price, closing_price,
-- result and pnl stay NULL until a real provider executes the trade.

BEGIN;

CREATE TABLE IF NOT EXISTS mamba_packages (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  description TEXT,
  price_usd NUMERIC(24,2) NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 30,
  trades_per_day INTEGER NOT NULL,
  max_daily_volume_usd NUMERIC(24,2) NOT NULL,
  asset_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  strategy_access_level TEXT NOT NULL DEFAULT 'starter',
  risk_features JSONB NOT NULL DEFAULT '[]'::jsonb,
  trade_history_days INTEGER NOT NULL DEFAULT 30,
  priority_execution TEXT NOT NULL DEFAULT 'standard',
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_packages_slug_unique ON mamba_packages (slug);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_packages_name_unique ON mamba_packages (name);
CREATE INDEX IF NOT EXISTS mamba_packages_sort_idx ON mamba_packages (sort_order);

CREATE TABLE IF NOT EXISTS mamba_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  package_id TEXT NOT NULL,
  package_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  price_paid_usd NUMERIC(24,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  is_annual BOOLEAN NOT NULL DEFAULT FALSE,
  annual_request_id TEXT,
  trades_per_day INTEGER NOT NULL,
  max_daily_volume_usd NUMERIC(24,2) NOT NULL,
  activated_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  suspended_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  suspended_reason TEXT,
  paused_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- At most ONE active subscription per user (expired/suspended/cancelled rows may accumulate).
CREATE UNIQUE INDEX IF NOT EXISTS mamba_subscriptions_user_active_unique
  ON mamba_subscriptions (user_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS mamba_subscriptions_user_idx ON mamba_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS mamba_subscriptions_status_idx ON mamba_subscriptions (status);
CREATE INDEX IF NOT EXISTS mamba_subscriptions_expires_idx ON mamba_subscriptions (expires_at);

CREATE TABLE IF NOT EXISTS mamba_subscription_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  subscription_id TEXT,
  wallet_transaction_id TEXT,
  type TEXT NOT NULL,
  amount NUMERIC(24,2) NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'completed',
  idempotency_key TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_subscription_transactions_idempotency_unique
  ON mamba_subscription_transactions (idempotency_key);
CREATE INDEX IF NOT EXISTS mamba_subscription_transactions_user_idx
  ON mamba_subscription_transactions (user_id);

CREATE TABLE IF NOT EXISTS mamba_daily_allowances (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  subscription_id TEXT NOT NULL,
  allowance_date TEXT NOT NULL,
  trades_limit INTEGER NOT NULL,
  trades_used INTEGER NOT NULL DEFAULT 0,
  reset_at TIMESTAMPTZ NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_daily_allowances_user_date_unique
  ON mamba_daily_allowances (user_id, allowance_date);
CREATE INDEX IF NOT EXISTS mamba_daily_allowances_sub_idx
  ON mamba_daily_allowances (subscription_id);

CREATE TABLE IF NOT EXISTS mamba_trades (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  reference TEXT NOT NULL,
  subscription_id TEXT,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  execution_status TEXT NOT NULL DEFAULT 'awaiting_live_execution_configuration',
  requested_price NUMERIC(24,8),
  opening_price NUMERIC(24,8),
  closing_price NUMERIC(24,8),
  result TEXT,
  pnl NUMERIC(24,8),
  fee NUMERIC(24,8) NOT NULL DEFAULT 0,
  provider_ref TEXT,
  error_message TEXT,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  executed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_trades_reference_unique ON mamba_trades (reference);
CREATE INDEX IF NOT EXISTS mamba_trades_user_idx ON mamba_trades (user_id);
CREATE INDEX IF NOT EXISTS mamba_trades_status_idx ON mamba_trades (status);
CREATE INDEX IF NOT EXISTS mamba_trades_symbol_idx ON mamba_trades (symbol);

CREATE TABLE IF NOT EXISTS mamba_annual_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  package_id TEXT NOT NULL,
  package_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT,
  review_note TEXT,
  activated_subscription_id TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mamba_annual_requests_user_idx ON mamba_annual_requests (user_id);
CREATE INDEX IF NOT EXISTS mamba_annual_requests_status_idx ON mamba_annual_requests (status);

-- Immutable audit log: the API only ever INSERTs and SELECTs. No UPDATE/DELETE
-- endpoint exists for this table; do not add one without a product decision.
CREATE TABLE IF NOT EXISTS mamba_audit_logs (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  admin_email TEXT,
  action TEXT NOT NULL,
  target_user_id TEXT,
  target_id TEXT,
  target_type TEXT,
  reason TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS mamba_audit_logs_admin_idx ON mamba_audit_logs (admin_id);
CREATE INDEX IF NOT EXISTS mamba_audit_logs_target_user_idx ON mamba_audit_logs (target_user_id);
CREATE INDEX IF NOT EXISTS mamba_audit_logs_created_idx ON mamba_audit_logs (created_at);

CREATE TABLE IF NOT EXISTS mamba_config (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  value JSONB,
  updated_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS mamba_config_key_unique ON mamba_config (key);

-- Default global configuration (admin can change these from the Mamba admin panel).
INSERT INTO mamba_config (id, key, value) VALUES
  ('cfg-global-trading-paused', 'global_trading_paused', 'false'::jsonb),
  ('cfg-emergency-shutdown', 'emergency_shutdown', 'false'::jsonb),
  ('cfg-new-subscriptions-enabled', 'new_subscriptions_enabled', 'true'::jsonb),
  ('cfg-automated-execution-enabled', 'automated_execution_enabled', 'false'::jsonb),
  ('cfg-permitted-assets', 'permitted_assets', '["EURUSD","GBPUSD","USDJPY","XAUUSD","BTCUSD","ETHUSD"]'::jsonb),
  ('cfg-allowed-durations-minutes', 'allowed_durations_minutes', '[1,5,15,30,60,240]'::jsonb),
  ('cfg-max-risk-per-trade-pct', 'max_risk_per_trade_pct', '2'::jsonb),
  ('cfg-daily-reset-timezone', 'daily_reset_timezone', '"UTC"'::jsonb),
  ('cfg-execution-provider', 'execution_provider', '"none"'::jsonb)
ON CONFLICT (key) DO NOTHING;

COMMIT;
