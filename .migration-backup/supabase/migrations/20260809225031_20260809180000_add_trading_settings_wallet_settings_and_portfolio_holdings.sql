/*
# Add Trading Settings, Wallet Settings, and Portfolio Holdings Management

## Purpose
Gives admins full control over:
1. Trading parameters: supported asset categories, trading availability (on/off), fees, commissions, spreads, min/max order sizes, leverage, margin per category
2. Wallet settings: supported currencies, deposit/withdraw on/off, min/max deposit/withdraw amounts, transfer on/off, min/max transfer amounts
3. Portfolio holdings: admin-managed positions/holdings per user with override capability

## New Tables

### trading_settings (singleton row, id=1)
- `id` int PRIMARY KEY DEFAULT 1
- `trading_enabled` boolean NOT NULL DEFAULT true — master switch for all trading
- `supported_categories` text[] NOT NULL DEFAULT '{Forex,Crypto,Stocks,Commodities,Indices}' — which asset tabs are visible
- `default_fee_bps` numeric NOT NULL DEFAULT 2 — trading fee in basis points (2 = 0.02%)
- `default_commission_bps` numeric NOT NULL DEFAULT 1 — commission in basis points
- `crypto_spread_bps` numeric NOT NULL DEFAULT 2 — spread for crypto instruments
- `other_spread_bps` numeric NOT NULL DEFAULT 0.5 — spread for non-crypto
- `min_order_size` numeric NOT NULL DEFAULT 0 — minimum order size
- `max_order_size` numeric NOT NULL DEFAULT 1000000 — maximum order size
- `default_leverage` integer NOT NULL DEFAULT 1 — default leverage (1 = no leverage)
- `max_leverage` integer NOT NULL DEFAULT 100 — maximum leverage allowed
- `leverage_per_category` jsonb NOT NULL DEFAULT '{}' — e.g. {"Forex":100,"Crypto":10,"Stocks":5}
- `margin_per_category` jsonb NOT NULL DEFAULT '{}' — e.g. {"Forex":1,"Crypto":1,"Stocks":1} (1 = full margin)
- `updated_at` timestamptz NOT NULL DEFAULT now()

### wallet_settings (singleton row, id=1)
- `id` int PRIMARY KEY DEFAULT 1
- `deposits_enabled` boolean NOT NULL DEFAULT true
- `withdrawals_enabled` boolean NOT NULL DEFAULT true
- `transfers_enabled` boolean NOT NULL DEFAULT true
- `supported_fiat_currencies` text[] NOT NULL DEFAULT '{USD}'
- `supported_crypto_currencies` text[] NOT NULL DEFAULT '{BTC/USD,ETH/USD,SOL/USD,XRP/USD}'
- `min_deposit` numeric NOT NULL DEFAULT 10
- `max_deposit` numeric NOT NULL DEFAULT 100000
- `min_withdrawal` numeric NOT NULL DEFAULT 10
- `max_withdrawal` numeric NOT NULL DEFAULT 100000
- `min_transfer` numeric NOT NULL DEFAULT 1
- `max_transfer` numeric NOT NULL DEFAULT 100000
- `deposit_fee_bps` numeric NOT NULL DEFAULT 0
- `withdrawal_fee_bps` numeric NOT NULL DEFAULT 0
- `transfer_fee_bps` numeric NOT NULL DEFAULT 0
- `updated_at` timestamptz NOT NULL DEFAULT now()

### portfolio_holdings (admin-managed positions per user)
- `id` uuid PRIMARY KEY DEFAULT gen_random_uuid()
- `user_id` uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
- `symbol` text NOT NULL — instrument symbol
- `name` text — display name override
- `category` text NOT NULL — Forex/Crypto/Stocks/Commodities/Indices
- `quantity` numeric NOT NULL DEFAULT 0 — number of units held
- `entry_price` numeric NOT NULL DEFAULT 0 — average entry price
- `current_price_override` numeric — admin-set current price (null = use market)
- `pnl_override` numeric — admin-set P/L (null = computed)
- `is_active` boolean NOT NULL DEFAULT true — visible on dashboard
- `sort_order` integer NOT NULL DEFAULT 0
- `created_at` timestamptz NOT NULL DEFAULT now()
- `updated_at` timestamptz NOT NULL DEFAULT now()
- UNIQUE(user_id, symbol)

## Security
- RLS on trading_settings: admin-only CRUD
- RLS on wallet_settings: admin-only CRUD
- RLS on portfolio_holdings: admin full CRUD, users SELECT their own
- All admin functions check is_admin internally
- get_trading_settings and get_wallet_settings callable by any authenticated user (read-only)
- get_my_holdings callable by authenticated users (returns own holdings only)

## Admin Functions
1. admin_get_trading_settings() — returns the singleton trading settings row
2. admin_update_trading_settings(...) — updates all trading settings fields
3. admin_get_wallet_settings() — returns the singleton wallet settings row
4. admin_update_wallet_settings(...) — updates all wallet settings fields
5. admin_get_user_holdings(target_user_id) — returns all holdings for a user
6. admin_upsert_holding(...) — insert or update a holding for a user
7. admin_delete_holding(p_holding_id) — delete a holding
8. get_trading_settings() — public read for authenticated users
9. get_wallet_settings() — public read for authenticated users
10. get_my_holdings() — users read their own holdings
*/

-- ═══ Trading Settings ═══════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS trading_settings (
  id int PRIMARY KEY DEFAULT 1,
  trading_enabled boolean NOT NULL DEFAULT true,
  supported_categories text[] NOT NULL DEFAULT '{Forex,Crypto,Stocks,Commodities,Indices}',
  default_fee_bps numeric NOT NULL DEFAULT 2,
  default_commission_bps numeric NOT NULL DEFAULT 1,
  crypto_spread_bps numeric NOT NULL DEFAULT 2,
  other_spread_bps numeric NOT NULL DEFAULT 0.5,
  min_order_size numeric NOT NULL DEFAULT 0,
  max_order_size numeric NOT NULL DEFAULT 1000000,
  default_leverage integer NOT NULL DEFAULT 1,
  max_leverage integer NOT NULL DEFAULT 100,
  leverage_per_category jsonb NOT NULL DEFAULT '{}'::jsonb,
  margin_per_category jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trading_settings_singleton CHECK (id = 1)
);

ALTER TABLE trading_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_trading_settings" ON trading_settings;
CREATE POLICY "admin_all_trading_settings"
  ON trading_settings FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true));

INSERT INTO trading_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ═══ Wallet Settings ════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS wallet_settings (
  id int PRIMARY KEY DEFAULT 1,
  deposits_enabled boolean NOT NULL DEFAULT true,
  withdrawals_enabled boolean NOT NULL DEFAULT true,
  transfers_enabled boolean NOT NULL DEFAULT true,
  supported_fiat_currencies text[] NOT NULL DEFAULT '{USD}',
  supported_crypto_currencies text[] NOT NULL DEFAULT '{BTC/USD,ETH/USD,SOL/USD,XRP/USD}',
  min_deposit numeric NOT NULL DEFAULT 10,
  max_deposit numeric NOT NULL DEFAULT 100000,
  min_withdrawal numeric NOT NULL DEFAULT 10,
  max_withdrawal numeric NOT NULL DEFAULT 100000,
  min_transfer numeric NOT NULL DEFAULT 1,
  max_transfer numeric NOT NULL DEFAULT 100000,
  deposit_fee_bps numeric NOT NULL DEFAULT 0,
  withdrawal_fee_bps numeric NOT NULL DEFAULT 0,
  transfer_fee_bps numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wallet_settings_singleton CHECK (id = 1)
);

ALTER TABLE wallet_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_all_wallet_settings" ON wallet_settings;
CREATE POLICY "admin_all_wallet_settings"
  ON wallet_settings FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true));

INSERT INTO wallet_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ═══ Portfolio Holdings ══════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS portfolio_holdings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  name text,
  category text NOT NULL CHECK (category IN ('Forex','Crypto','Stocks','Commodities','Indices')),
  quantity numeric NOT NULL DEFAULT 0,
  entry_price numeric NOT NULL DEFAULT 0,
  current_price_override numeric,
  pnl_override numeric,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, symbol)
);

ALTER TABLE portfolio_holdings ENABLE ROW LEVEL SECURITY;

-- Admin: full CRUD
DROP POLICY IF EXISTS "admin_all_holdings" ON portfolio_holdings;
CREATE POLICY "admin_all_holdings"
  ON portfolio_holdings FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true));

-- Users: read own holdings only
DROP POLICY IF EXISTS "select_own_holdings" ON portfolio_holdings;
CREATE POLICY "select_own_holdings"
  ON portfolio_holdings FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- ═══ Admin Functions: Trading Settings ══════════════════════════════════

CREATE OR REPLACE FUNCTION admin_get_trading_settings()
RETURNS trading_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
  row trading_settings%ROWTYPE;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  SELECT * INTO row FROM trading_settings WHERE id = 1;
  RETURN row;
END;
$$;

CREATE OR REPLACE FUNCTION admin_update_trading_settings(
  p_trading_enabled boolean,
  p_supported_categories text[],
  p_default_fee_bps numeric,
  p_default_commission_bps numeric,
  p_crypto_spread_bps numeric,
  p_other_spread_bps numeric,
  p_min_order_size numeric,
  p_max_order_size numeric,
  p_default_leverage integer,
  p_max_leverage integer,
  p_leverage_per_category jsonb,
  p_margin_per_category jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  UPDATE trading_settings SET
    trading_enabled = p_trading_enabled,
    supported_categories = p_supported_categories,
    default_fee_bps = p_default_fee_bps,
    default_commission_bps = p_default_commission_bps,
    crypto_spread_bps = p_crypto_spread_bps,
    other_spread_bps = p_other_spread_bps,
    min_order_size = p_min_order_size,
    max_order_size = p_max_order_size,
    default_leverage = p_default_leverage,
    max_leverage = p_max_leverage,
    leverage_per_category = p_leverage_per_category,
    margin_per_category = p_margin_per_category,
    updated_at = now()
  WHERE id = 1;
END;
$$;

-- ═══ Admin Functions: Wallet Settings ═══════════════════════════════════

CREATE OR REPLACE FUNCTION admin_get_wallet_settings()
RETURNS wallet_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
  row wallet_settings%ROWTYPE;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  SELECT * INTO row FROM wallet_settings WHERE id = 1;
  RETURN row;
END;
$$;

CREATE OR REPLACE FUNCTION admin_update_wallet_settings(
  p_deposits_enabled boolean,
  p_withdrawals_enabled boolean,
  p_transfers_enabled boolean,
  p_supported_fiat_currencies text[],
  p_supported_crypto_currencies text[],
  p_min_deposit numeric,
  p_max_deposit numeric,
  p_min_withdrawal numeric,
  p_max_withdrawal numeric,
  p_min_transfer numeric,
  p_max_transfer numeric,
  p_deposit_fee_bps numeric,
  p_withdrawal_fee_bps numeric,
  p_transfer_fee_bps numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  UPDATE wallet_settings SET
    deposits_enabled = p_deposits_enabled,
    withdrawals_enabled = p_withdrawals_enabled,
    transfers_enabled = p_transfers_enabled,
    supported_fiat_currencies = p_supported_fiat_currencies,
    supported_crypto_currencies = p_supported_crypto_currencies,
    min_deposit = p_min_deposit,
    max_deposit = p_max_deposit,
    min_withdrawal = p_min_withdrawal,
    max_withdrawal = p_max_withdrawal,
    min_transfer = p_min_transfer,
    max_transfer = p_max_transfer,
    deposit_fee_bps = p_deposit_fee_bps,
    withdrawal_fee_bps = p_withdrawal_fee_bps,
    transfer_fee_bps = p_transfer_fee_bps,
    updated_at = now()
  WHERE id = 1;
END;
$$;

-- ═══ Admin Functions: Portfolio Holdings ════════════════════════════════

CREATE OR REPLACE FUNCTION admin_get_user_holdings(target_user_id uuid)
RETURNS TABLE(
  id uuid,
  user_id uuid,
  symbol text,
  name text,
  category text,
  quantity numeric,
  entry_price numeric,
  current_price_override numeric,
  pnl_override numeric,
  is_active boolean,
  sort_order integer,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY SELECT * FROM portfolio_holdings WHERE user_id = target_user_id ORDER BY sort_order, symbol;
END;
$$;

CREATE OR REPLACE FUNCTION admin_upsert_holding(
  p_user_id uuid,
  p_symbol text,
  p_name text,
  p_category text,
  p_quantity numeric,
  p_entry_price numeric,
  p_current_price_override numeric,
  p_pnl_override numeric,
  p_is_active boolean,
  p_sort_order integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
  holding_id uuid;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  INSERT INTO portfolio_holdings (user_id, symbol, name, category, quantity, entry_price, current_price_override, pnl_override, is_active, sort_order)
  VALUES (p_user_id, p_symbol, p_name, p_category, p_quantity, p_entry_price, p_current_price_override, p_pnl_override, p_is_active, p_sort_order)
  ON CONFLICT (user_id, symbol) DO UPDATE SET
    name = EXCLUDED.name,
    category = EXCLUDED.category,
    quantity = EXCLUDED.quantity,
    entry_price = EXCLUDED.entry_price,
    current_price_override = EXCLUDED.current_price_override,
    pnl_override = EXCLUDED.pnl_override,
    is_active = EXCLUDED.is_active,
    sort_order = EXCLUDED.sort_order,
    updated_at = now()
  RETURNING id INTO holding_id;
  RETURN holding_id;
END;
$$;

CREATE OR REPLACE FUNCTION admin_delete_holding(p_holding_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  is_admin boolean;
BEGIN
  SELECT is_admin INTO is_admin FROM profiles WHERE id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  DELETE FROM portfolio_holdings WHERE id = p_holding_id;
END;
$$;

-- ═══ Public Read Functions (for authenticated customers) ════════════════

CREATE OR REPLACE FUNCTION get_trading_settings()
RETURNS TABLE(
  trading_enabled boolean,
  supported_categories text[],
  default_fee_bps numeric,
  default_commission_bps numeric,
  crypto_spread_bps numeric,
  other_spread_bps numeric,
  min_order_size numeric,
  max_order_size numeric,
  default_leverage integer,
  max_leverage integer,
  leverage_per_category jsonb,
  margin_per_category jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY SELECT
    trading_enabled, supported_categories, default_fee_bps, default_commission_bps,
    crypto_spread_bps, other_spread_bps, min_order_size, max_order_size,
    default_leverage, max_leverage, leverage_per_category, margin_per_category
  FROM trading_settings WHERE id = 1;
END;
$$;

CREATE OR REPLACE FUNCTION get_wallet_settings()
RETURNS TABLE(
  deposits_enabled boolean,
  withdrawals_enabled boolean,
  transfers_enabled boolean,
  supported_fiat_currencies text[],
  supported_crypto_currencies text[],
  min_deposit numeric,
  max_deposit numeric,
  min_withdrawal numeric,
  max_withdrawal numeric,
  min_transfer numeric,
  max_transfer numeric,
  deposit_fee_bps numeric,
  withdrawal_fee_bps numeric,
  transfer_fee_bps numeric
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY SELECT
    deposits_enabled, withdrawals_enabled, transfers_enabled,
    supported_fiat_currencies, supported_crypto_currencies,
    min_deposit, max_deposit, min_withdrawal, max_withdrawal,
    min_transfer, max_transfer,
    deposit_fee_bps, withdrawal_fee_bps, transfer_fee_bps
  FROM wallet_settings WHERE id = 1;
END;
$$;

CREATE OR REPLACE FUNCTION get_my_holdings()
RETURNS TABLE(
  id uuid,
  symbol text,
  name text,
  category text,
  quantity numeric,
  entry_price numeric,
  current_price_override numeric,
  pnl_override numeric,
  is_active boolean,
  sort_order integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY SELECT
    id, symbol, name, category, quantity, entry_price,
    current_price_override, pnl_override, is_active, sort_order
  FROM portfolio_holdings
  WHERE user_id = auth.uid() AND is_active = true
  ORDER BY sort_order, symbol;
END;
$$;

-- ═══ Grants ═════════════════════════════════════════════════════════════

GRANT EXECUTE ON FUNCTION admin_get_trading_settings TO authenticated;
GRANT EXECUTE ON FUNCTION admin_update_trading_settings TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_wallet_settings TO authenticated;
GRANT EXECUTE ON FUNCTION admin_update_wallet_settings TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_user_holdings TO authenticated;
GRANT EXECUTE ON FUNCTION admin_upsert_holding TO authenticated;
GRANT EXECUTE ON FUNCTION admin_delete_holding TO authenticated;
GRANT EXECUTE ON FUNCTION get_trading_settings TO authenticated;
GRANT EXECUTE ON FUNCTION get_wallet_settings TO authenticated;
GRANT EXECUTE ON FUNCTION get_my_holdings TO authenticated;
