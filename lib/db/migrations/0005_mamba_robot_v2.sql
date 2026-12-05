-- MAMBA ROBOT v2 (migration 0005)
-- Applies on top of 0001/0002 (Mamba v1) and 0004 (client withdrawal codes).
-- Idempotent: every statement is safe to re-run. v1 tables and data are untouched.
-- See MAMBA_V2_NOTES.md for the balance model, the price-feed honesty note,
-- and why there is no separate account_balances table.
BEGIN;

-- ---------------------------------------------------------------------------
-- Balance model: the Mamba balance is a column on portfolios (the canonical
-- per-user balance row, one per user) mirrored onto wallets. No second
-- balance table: portfolios is already the single source of truth.
-- ---------------------------------------------------------------------------
ALTER TABLE portfolios ADD COLUMN IF NOT EXISTS mamba_balance NUMERIC(24,8) NOT NULL DEFAULT 0;
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS mamba_balance NUMERIC(24,8) NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Subscriptions: v2 terms (MONTHLY/QUARTERLY/HALF_YEAR/ANNUAL) + runs state.
-- ---------------------------------------------------------------------------
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS term TEXT NOT NULL DEFAULT 'MONTHLY';
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS charged_amount NUMERIC(24,8) NOT NULL DEFAULT 0;
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS runs_active BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS flow_direction TEXT;
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS runs_activated_at TIMESTAMPTZ;
ALTER TABLE mamba_subscriptions ADD COLUMN IF NOT EXISTS runs_activated_by TEXT;
-- Backfill v1 rows: v1 stored the amount actually charged in price_paid_usd.
UPDATE mamba_subscriptions SET charged_amount = price_paid_usd WHERE charged_amount = 0;

-- ---------------------------------------------------------------------------
-- Annual requests: the admin may approve at a price they set.
-- ---------------------------------------------------------------------------
ALTER TABLE mamba_annual_requests ADD COLUMN IF NOT EXISTS approved_price_usd NUMERIC(24,8);

-- ---------------------------------------------------------------------------
-- Deposits: flag deposits started from the Mamba section.
-- ---------------------------------------------------------------------------
ALTER TABLE deposit_requests ADD COLUMN IF NOT EXISTS is_mamba BOOLEAN NOT NULL DEFAULT FALSE;

-- ---------------------------------------------------------------------------
-- Packages: rename #50 to Mamba Absolute, and correct the daily cap to
-- price x 2.5 (the v1 seed used price x 2).
-- ---------------------------------------------------------------------------
UPDATE mamba_packages SET name = 'Mamba Absolute' WHERE id = 'mamba-ultimate';
UPDATE mamba_packages SET max_daily_volume_usd = price_usd * 2.5;

-- ---------------------------------------------------------------------------
-- Trade records: the v2 robot's trades. Separate from v1 mamba_trades
-- (trade intents for the legacy Activate flow), which stays untouched.
-- provider_trade_id is MB-1000, MB-1001, ... from a sequence.
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS mamba_trade_ref_seq START WITH 1000;
CREATE TABLE IF NOT EXISTS mamba_trade_records (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL REFERENCES mamba_subscriptions(id),
  provider_trade_id TEXT NOT NULL UNIQUE,
  asset_symbol TEXT NOT NULL,
  asset_name TEXT NOT NULL,
  asset_category TEXT NOT NULL,
  direction TEXT NOT NULL,
  trade_date DATE NOT NULL,
  seq INTEGER NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closes_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ,
  duration_seconds INTEGER NOT NULL DEFAULT 86400,
  status TEXT NOT NULL DEFAULT 'EXECUTING',
  stake_amount NUMERIC(24,8) NOT NULL,
  score_at_open NUMERIC(6,2),
  score_label_at_open TEXT,
  target_price NUMERIC(24,8),
  target_set_at TIMESTAMPTZ,
  target_set_by TEXT,
  target_reason TEXT,
  opening_price NUMERIC(24,8) NOT NULL,
  closing_price NUMERIC(24,8),
  result_amount NUMERIC(24,8),
  fees NUMERIC(24,8) NOT NULL DEFAULT 0,
  price_source TEXT NOT NULL DEFAULT 'platform-market-stream',
  price_unavailable BOOLEAN NOT NULL DEFAULT FALSE,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Idempotency: one trade per (subscription, day, ordinal) — the same day's
-- trades can never open twice.
CREATE UNIQUE INDEX IF NOT EXISTS mamba_trade_records_day_seq_unique
  ON mamba_trade_records (subscription_id, trade_date, seq);
CREATE INDEX IF NOT EXISTS mamba_trade_records_user_idx
  ON mamba_trade_records (user_id, opened_at DESC);
CREATE INDEX IF NOT EXISTS mamba_trade_records_status_idx
  ON mamba_trade_records (status, closes_at);
CREATE INDEX IF NOT EXISTS mamba_trade_records_subscription_idx
  ON mamba_trade_records (subscription_id, opened_at DESC);

-- ---------------------------------------------------------------------------
-- Robot settings: a single row. Backfilled from the v1 mamba_config keys.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mamba_robot_settings (
  id TEXT PRIMARY KEY,
  subscriptions_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  execution_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  globally_paused BOOLEAN NOT NULL DEFAULT FALSE,
  execution_provider_name TEXT NOT NULL DEFAULT 'none',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- NOTE: mamba_config.value is JSONB in the live schema, so the backfill
-- compares against a JSONB boolean and extracts the provider name as text.
INSERT INTO mamba_robot_settings
  (id, subscriptions_enabled, execution_enabled, globally_paused, execution_provider_name)
SELECT 'mamba-robot-settings',
  COALESCE((SELECT (value = 'true'::jsonb) FROM mamba_config WHERE key = 'subscriptions_enabled'), TRUE),
  COALESCE((SELECT (value = 'true'::jsonb) FROM mamba_config WHERE key = 'execution_enabled'), FALSE),
  COALESCE((SELECT (value = 'true'::jsonb) FROM mamba_config WHERE key = 'globally_paused'), FALSE),
  COALESCE((SELECT value #>> '{}' FROM mamba_config WHERE key = 'execution_provider'), 'none')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- v2 admin audit. v2 admin actions write here AND to the v1
-- mamba_audit_logs table, so both logs stay complete.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mamba_admin_audit (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL,
  admin_email TEXT,
  target_user_id TEXT,
  action TEXT NOT NULL,
  reason TEXT NOT NULL,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mamba_admin_audit_target_idx
  ON mamba_admin_audit (target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS mamba_admin_audit_action_idx
  ON mamba_admin_audit (action, created_at DESC);

COMMIT;
