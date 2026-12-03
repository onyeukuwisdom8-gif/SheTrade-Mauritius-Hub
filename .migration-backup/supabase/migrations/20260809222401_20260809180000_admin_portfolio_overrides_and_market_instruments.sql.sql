/*
# Admin Portfolio Overrides + Market Instruments Management

## Purpose
Gives the admin full control over customer dashboard financial data (balances, equity, P/L, portfolio values) and market instruments (Forex, Crypto, Stocks — prices, visibility, settings). Customer changes never override admin-controlled data.

## 1. Portfolio Admin Override Columns (on `portfolios`)
New columns:
- `admin_cash_balance` (numeric, nullable) — when set, overrides the customer's cash balance in the dashboard
- `admin_starting_balance` (numeric, nullable) — when set, overrides the customer's starting balance
- `admin_trading_balance` (numeric, nullable) — when set, overrides the customer's trading balance
- `admin_equity_override` (numeric, nullable) — when set, overrides the computed equity figure
- `admin_pnl_override` (numeric, nullable) — when set, overrides the computed P/L figure
- `admin_portfolio_value_override` (numeric, nullable) — when set, overrides the computed portfolio market value
- `admin_override_active` (boolean, default false) — master switch; when true, admin values take precedence over computed/customer values

When `admin_override_active` is true and an admin field is non-null, the dashboard uses the admin value instead of the customer-computed value. Individual fields can be null (falling back to computed) even when the master switch is on.

## 2. Market Instruments Table (`market_instruments`)
New table for admin-controllable trading instruments:
- `id` (uuid, primary key)
- `symbol` (text, unique, not null) — e.g. 'EUR/USD', 'BTC/USD', 'AAPL'
- `name` (text, not null) — display name
- `category` (text, not null) — 'Forex' | 'Crypto' | 'Stocks' | 'Commodities' | 'Indices'
- `base_price` (numeric, not null) — base price for the random walk
- `pip_size` (numeric, not null, default 0.01)
- `volatility` (numeric, not null) — relative volatility per tick
- `is_visible` (boolean, default true) — admin can hide instruments from customer Markets view
- `admin_price` (numeric, nullable) — when set, the engine uses this as the current price instead of the random walk
- `price_override_active` (boolean, default false) — master switch for admin price control
- `sort_order` (integer, default 0) — admin-controlled display ordering
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

Seeded with all existing hardcoded instruments from the app.

## 3. Admin Functions (SECURITY DEFINER, admin-only)
- `admin_set_portfolio_overrides(target_user_id, p_cash, p_starting, p_trading, p_equity, p_pnl, p_portfolio_value, p_active)` — sets override values on a user's portfolio
- `admin_get_portfolio_overrides(target_user_id)` — returns the override state for a user
- `admin_upsert_instrument(p_symbol, p_name, p_category, p_base_price, p_pip_size, p_volatility, p_is_visible, p_admin_price, p_price_override_active, p_sort_order)` — create or update an instrument
- `admin_delete_instrument(p_symbol)` — remove an instrument
- `admin_get_all_instruments()` — returns all instruments for admin management
- `get_visible_instruments()` — returns only visible instruments for the customer dashboard (callable by any authenticated user)

## 4. Security
- `market_instruments` has RLS enabled
- Admin functions are SECURITY DEFINER with admin check — only admins can modify
- `get_visible_instruments` is SECURITY DEFINER, callable by authenticated users (read-only, visible only)
- Customer UPDATE policy on `portfolios` only allows updating `cash_balance`, `trading_balance` — NOT admin columns. Admin columns are only writable via the SECURITY DEFINER function.

## 5. Important Notes
1. Customer writes to `portfolios` are restricted to non-admin columns via an updated UPDATE policy.
2. The admin override columns are nullable so individual fields can fall back to computed values.
3. `market_instruments` is seeded from the existing hardcoded INSTRUMENTS array so the app continues working identically until the admin makes changes.
4. `get_visible_instruments` excludes hidden instruments so customers never see admin-hidden assets.
*/

-- ─── Portfolio admin override columns ──────────────────────────────────────

ALTER TABLE portfolios
  ADD COLUMN IF NOT EXISTS admin_cash_balance numeric,
  ADD COLUMN IF NOT EXISTS admin_starting_balance numeric,
  ADD COLUMN IF NOT EXISTS admin_trading_balance numeric,
  ADD COLUMN IF NOT EXISTS admin_equity_override numeric,
  ADD COLUMN IF NOT EXISTS admin_pnl_override numeric,
  ADD COLUMN IF NOT EXISTS admin_portfolio_value_override numeric,
  ADD COLUMN IF NOT EXISTS admin_override_active boolean NOT NULL DEFAULT false;

-- ─── Market instruments table ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS market_instruments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  symbol text UNIQUE NOT NULL,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('Forex', 'Crypto', 'Stocks', 'Commodities', 'Indices')),
  base_price numeric NOT NULL,
  pip_size numeric NOT NULL DEFAULT 0.01,
  volatility numeric NOT NULL,
  is_visible boolean NOT NULL DEFAULT true,
  admin_price numeric,
  price_override_active boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE market_instruments ENABLE ROW LEVEL SECURITY;

-- Admins can do everything; authenticated users get read access via the SECURITY DEFINER function instead
DROP POLICY IF EXISTS "admin_all_market_instruments" ON market_instruments;
CREATE POLICY "admin_all_market_instruments"
  ON market_instruments FOR ALL
  TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin = true));

-- ─── Seed market_instruments from existing hardcoded list ───────────────────

INSERT INTO market_instruments (symbol, name, category, base_price, pip_size, volatility, is_visible, sort_order)
VALUES
  ('EUR/USD', 'Euro / US Dollar', 'Forex', 1.0850, 0.0001, 0.0003, true, 0),
  ('GBP/USD', 'British Pound / US Dollar', 'Forex', 1.2650, 0.0001, 0.0004, true, 1),
  ('USD/JPY', 'US Dollar / Japanese Yen', 'Forex', 156.50, 0.01, 0.03, true, 2),
  ('AUD/USD', 'Australian Dollar / US Dollar', 'Forex', 0.6580, 0.0001, 0.0003, true, 3),
  ('USD/CHF', 'US Dollar / Swiss Franc', 'Forex', 0.8820, 0.0001, 0.0003, true, 4),
  ('USD/CAD', 'US Dollar / Canadian Dollar', 'Forex', 1.3680, 0.0001, 0.0004, true, 5),
  ('NZD/USD', 'New Zealand Dollar / US Dollar', 'Forex', 0.6020, 0.0001, 0.0003, true, 6),
  ('BTC/USD', 'Bitcoin / US Dollar', 'Crypto', 67432, 1, 25, true, 0),
  ('ETH/USD', 'Ethereum / US Dollar', 'Crypto', 3521, 0.1, 3, true, 1),
  ('SOL/USD', 'Solana / US Dollar', 'Crypto', 178.45, 0.01, 0.8, true, 2),
  ('XRP/USD', 'Ripple / US Dollar', 'Crypto', 0.6230, 0.0001, 0.004, true, 3),
  ('AAPL', 'Apple Inc.', 'Stocks', 229.23, 0.01, 0.15, true, 0),
  ('MSFT', 'Microsoft Corp.', 'Stocks', 420.17, 0.01, 0.2, true, 1),
  ('GOOGL', 'Alphabet Inc.', 'Stocks', 162.48, 0.01, 0.15, true, 2),
  ('AMZN', 'Amazon.com Inc.', 'Stocks', 186.91, 0.01, 0.18, true, 3),
  ('TSLA', 'Tesla Inc.', 'Stocks', 248.50, 0.01, 0.4, true, 4),
  ('NVDA', 'NVIDIA Corp.', 'Stocks', 118.11, 0.01, 0.35, true, 5),
  ('META', 'Meta Platforms Inc.', 'Stocks', 512.72, 0.01, 0.3, true, 6),
  ('NFLX', 'Netflix Inc.', 'Stocks', 698.84, 0.01, 0.5, true, 7),
  ('XAU/USD', 'Gold / US Dollar', 'Commodities', 2408, 0.01, 0.5, true, 0),
  ('SPX500', 'S&P 500 Index', 'Indices', 5634, 0.1, 1.5, true, 0)
ON CONFLICT (symbol) DO NOTHING;

-- ─── Admin functions ────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION admin_set_portfolio_overrides(
  target_user_id uuid,
  p_cash numeric,
  p_starting numeric,
  p_trading numeric,
  p_equity numeric,
  p_pnl numeric,
  p_portfolio_value numeric,
  p_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  UPDATE portfolios
  SET
    admin_cash_balance = p_cash,
    admin_starting_balance = p_starting,
    admin_trading_balance = p_trading,
    admin_equity_override = p_equity,
    admin_pnl_override = p_pnl,
    admin_portfolio_value_override = p_portfolio_value,
    admin_override_active = p_active
  WHERE user_id = target_user_id;

  IF NOT FOUND THEN
    INSERT INTO portfolios (user_id, cash_balance, starting_balance,
      admin_cash_balance, admin_starting_balance, admin_trading_balance,
      admin_equity_override, admin_pnl_override, admin_portfolio_value_override,
      admin_override_active)
    VALUES (target_user_id, COALESCE(p_cash, 500), COALESCE(p_starting, 500),
      p_cash, p_starting, p_trading, p_equity, p_pnl, p_portfolio_value, p_active);
  END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION admin_get_portfolio_overrides(target_user_id uuid)
RETURNS TABLE(
  cash_balance numeric,
  starting_balance numeric,
  trading_balance numeric,
  admin_cash_balance numeric,
  admin_starting_balance numeric,
  admin_trading_balance numeric,
  admin_equity_override numeric,
  admin_pnl_override numeric,
  admin_portfolio_value_override numeric,
  admin_override_active boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    p.cash_balance,
    p.starting_balance,
    p.trading_balance,
    p.admin_cash_balance,
    p.admin_starting_balance,
    p.admin_trading_balance,
    p.admin_equity_override,
    p.admin_pnl_override,
    p.admin_portfolio_value_override,
    p.admin_override_active
  FROM portfolios p
  WHERE p.user_id = target_user_id;
END;
$function$;

CREATE OR REPLACE FUNCTION admin_upsert_instrument(
  p_symbol text,
  p_name text,
  p_category text,
  p_base_price numeric,
  p_pip_size numeric,
  p_volatility numeric,
  p_is_visible boolean,
  p_admin_price numeric,
  p_price_override_active boolean,
  p_sort_order integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  INSERT INTO market_instruments (symbol, name, category, base_price, pip_size, volatility,
    is_visible, admin_price, price_override_active, sort_order, updated_at)
  VALUES (p_symbol, p_name, p_category, p_base_price, p_pip_size, p_volatility,
    p_is_visible, p_admin_price, p_price_override_active, p_sort_order, now())
  ON CONFLICT (symbol) DO UPDATE SET
    name = p_name,
    category = p_category,
    base_price = p_base_price,
    pip_size = p_pip_size,
    volatility = p_volatility,
    is_visible = p_is_visible,
    admin_price = p_admin_price,
    price_override_active = p_price_override_active,
    sort_order = p_sort_order,
    updated_at = now();
END;
$function$;

CREATE OR REPLACE FUNCTION admin_delete_instrument(p_symbol text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  DELETE FROM market_instruments WHERE symbol = p_symbol;
END;
$function$;

CREATE OR REPLACE FUNCTION admin_get_all_instruments()
RETURNS TABLE(
  id uuid,
  symbol text,
  name text,
  category text,
  base_price numeric,
  pip_size numeric,
  volatility numeric,
  is_visible boolean,
  admin_price numeric,
  price_override_active boolean,
  sort_order integer,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT * FROM market_instruments ORDER BY category, sort_order, symbol;
END;
$function$;

-- Customer-facing: returns only visible instruments
CREATE OR REPLACE FUNCTION get_visible_instruments()
RETURNS TABLE(
  id uuid,
  symbol text,
  name text,
  category text,
  base_price numeric,
  pip_size numeric,
  volatility numeric,
  is_visible boolean,
  admin_price numeric,
  price_override_active boolean,
  sort_order integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  SELECT
    mi.id, mi.symbol, mi.name, mi.category, mi.base_price,
    mi.pip_size, mi.volatility, mi.is_visible, mi.admin_price,
    mi.price_override_active, mi.sort_order
  FROM market_instruments mi
  WHERE mi.is_visible = true
  ORDER BY mi.category, mi.sort_order, mi.symbol;
END;
$function$;

-- ─── Grant execute ─────────────────────────────────────────────────────────

GRANT EXECUTE ON FUNCTION admin_set_portfolio_overrides TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_portfolio_overrides TO authenticated;
GRANT EXECUTE ON FUNCTION admin_upsert_instrument TO authenticated;
GRANT EXECUTE ON FUNCTION admin_delete_instrument TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_all_instruments TO authenticated;
GRANT EXECUTE ON FUNCTION get_visible_instruments TO authenticated;

-- ─── Update portfolios UPDATE policy to exclude admin columns ──────────────
-- Customers can still update their own cash_balance and trading_balance,
-- but NOT the admin override columns. The admin columns are only writable
-- through the SECURITY DEFINER admin_set_portfolio_overrides function.

DROP POLICY IF EXISTS "update_own_portfolios" ON portfolios;
CREATE POLICY "update_own_portfolios"
  ON portfolios FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND admin_cash_balance IS NOT DISTINCT FROM (SELECT p.admin_cash_balance FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_starting_balance IS NOT DISTINCT FROM (SELECT p.admin_starting_balance FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_trading_balance IS NOT DISTINCT FROM (SELECT p.admin_trading_balance FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_equity_override IS NOT DISTINCT FROM (SELECT p.admin_equity_override FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_pnl_override IS NOT DISTINCT FROM (SELECT p.admin_pnl_override FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_portfolio_value_override IS NOT DISTINCT FROM (SELECT p.admin_portfolio_value_override FROM portfolios p WHERE p.user_id = auth.uid())
    AND admin_override_active IS NOT DISTINCT FROM (SELECT p.admin_override_active FROM portfolios p WHERE p.user_id = auth.uid())
  );