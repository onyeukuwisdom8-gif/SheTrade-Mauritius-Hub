-- =====================================================
-- Fix 1: gen_random_bytes() -> gen_random_uuid()
-- pgcrypto is installed in `extensions` schema, not `public`,
-- so gen_random_bytes is not in the search_path of functions
-- that SET search_path TO 'public'. Replace with the built-in
-- gen_random_uuid() which is always available (Postgres 13+).
-- =====================================================

-- 1a. ensure_wallet()
CREATE OR REPLACE FUNCTION public.ensure_wallet()
RETURNS wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
existing_wallet wallets%ROWTYPE;
new_account_number text;
v_portfolio portfolios%ROWTYPE;
BEGIN
SELECT * INTO existing_wallet FROM wallets WHERE user_id = auth.uid();
IF FOUND THEN
  -- Sync wallet balance from portfolio to fix any historical drift
  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = auth.uid();
  IF v_portfolio IS NOT NULL AND v_portfolio.cash_balance IS NOT NULL THEN
    UPDATE wallets
    SET available_balance = v_portfolio.cash_balance,
        total_balance = v_portfolio.cash_balance + COALESCE(v_portfolio.trading_balance, 0),
        updated_at = now()
    WHERE user_id = auth.uid() AND id = existing_wallet.id
    RETURNING * INTO existing_wallet;
  END IF;
  RETURN existing_wallet;
END IF;

-- Create new wallet, syncing balance from portfolio if one exists
SELECT * INTO v_portfolio FROM portfolios WHERE user_id = auth.uid();

new_account_number := 'SH' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

INSERT INTO wallets (user_id, account_number, currency, available_balance, total_balance, total_deposits)
VALUES (
  auth.uid(),
  new_account_number,
  'USD',
  COALESCE(v_portfolio.cash_balance, 0),
  COALESCE(v_portfolio.cash_balance, 0) + COALESCE(v_portfolio.trading_balance, 0),
  COALESCE(v_portfolio.starting_balance, 0)
)
RETURNING * INTO existing_wallet;

RETURN existing_wallet;
END;
$function$;

-- 1b. process_deposit(p_amount numeric, p_description text)
CREATE OR REPLACE FUNCTION public.process_deposit(p_amount numeric, p_description text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user_id uuid := auth.uid();
v_portfolio portfolios%ROWTYPE;
v_wallet wallets%ROWTYPE;
v_new_cash numeric;
v_tx_id text;
BEGIN
IF v_user_id IS NULL THEN
  RAISE EXCEPTION 'Authentication required';
END IF;

IF p_amount IS NULL OR p_amount <= 0 THEN
  RAISE EXCEPTION 'Invalid deposit amount';
END IF;

IF p_amount > 1000000 THEN
  RAISE EXCEPTION 'Deposit amount exceeds maximum allowed';
END IF;

SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
IF v_portfolio IS NULL THEN
  RAISE EXCEPTION 'Portfolio not found';
END IF;

v_new_cash := v_portfolio.cash_balance + p_amount;

UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
IF v_wallet IS NULL THEN
  PERFORM ensure_wallet();
  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
END IF;

UPDATE wallets
SET available_balance = v_new_cash,
    total_balance = v_new_cash + COALESCE(v_portfolio.trading_balance, 0),
    total_deposits = v_wallet.total_deposits + p_amount,
    updated_at = now()
WHERE user_id = v_user_id;

v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
VALUES (v_user_id, v_tx_id, 'deposit', p_amount, 'USD', 'completed',
  COALESCE(p_description, 'Wallet deposit'), 'credit', v_new_cash);

RETURN jsonb_build_object('success', true, 'new_balance', v_new_cash, 'tx_id', v_tx_id);
END;
$function$;

-- 1c. process_withdrawal(p_amount numeric, p_description text)
CREATE OR REPLACE FUNCTION public.process_withdrawal(p_amount numeric, p_description text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user_id uuid := auth.uid();
v_portfolio portfolios%ROWTYPE;
v_wallet wallets%ROWTYPE;
v_new_cash numeric;
v_tx_id text;
BEGIN
IF v_user_id IS NULL THEN
  RAISE EXCEPTION 'Authentication required';
END IF;

IF p_amount IS NULL OR p_amount <= 0 THEN
  RAISE EXCEPTION 'Invalid withdrawal amount';
END IF;

SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
IF v_portfolio IS NULL THEN
  RAISE EXCEPTION 'Portfolio not found';
END IF;

IF p_amount > v_portfolio.cash_balance THEN
  RAISE EXCEPTION 'Insufficient cash balance';
END IF;

v_new_cash := v_portfolio.cash_balance - p_amount;

UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
IF v_wallet IS NULL THEN
  PERFORM ensure_wallet();
  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
END IF;

UPDATE wallets
SET available_balance = v_new_cash,
    total_balance = v_new_cash + COALESCE(v_portfolio.trading_balance, 0),
    total_withdrawals = v_wallet.total_withdrawals + p_amount,
    updated_at = now()
WHERE user_id = v_user_id;

v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
VALUES (v_user_id, v_tx_id, 'withdraw', p_amount, 'USD', 'completed',
  COALESCE(p_description, 'Wallet withdrawal'), 'debit', v_new_cash);

RETURN jsonb_build_object('success', true, 'new_balance', v_new_cash, 'tx_id', v_tx_id);
END;
$function$;

-- 1d. process_transfer(p_amount numeric, p_direction text, p_description text)
CREATE OR REPLACE FUNCTION public.process_transfer(p_amount numeric, p_direction text, p_description text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_user_id uuid := auth.uid();
v_portfolio portfolios%ROWTYPE;
v_wallet wallets%ROWTYPE;
v_new_cash numeric;
v_new_trading numeric;
v_tx_id text;
v_tx_type text;
v_direction text;
v_desc text;
BEGIN
IF v_user_id IS NULL THEN
  RAISE EXCEPTION 'Authentication required';
END IF;

IF p_amount IS NULL OR p_amount <= 0 THEN
  RAISE EXCEPTION 'Invalid transfer amount';
END IF;

IF p_direction NOT IN ('to_trading', 'to_cash') THEN
  RAISE EXCEPTION 'Invalid transfer direction';
END IF;

SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
IF v_portfolio IS NULL THEN
  RAISE EXCEPTION 'Portfolio not found';
END IF;

IF p_direction = 'to_trading' THEN
  IF p_amount > v_portfolio.cash_balance THEN
    RAISE EXCEPTION 'Insufficient cash balance';
  END IF;
  v_new_cash := v_portfolio.cash_balance - p_amount;
  v_new_trading := COALESCE(v_portfolio.trading_balance, 0) + p_amount;
  v_tx_type := 'transfer_out';
  v_direction := 'debit';
  v_desc := 'Transfer to trading balance';
ELSE
  IF p_amount > COALESCE(v_portfolio.trading_balance, 0) THEN
    RAISE EXCEPTION 'Insufficient trading balance';
  END IF;
  v_new_cash := v_portfolio.cash_balance + p_amount;
  v_new_trading := COALESCE(v_portfolio.trading_balance, 0) - p_amount;
  v_tx_type := 'transfer_in';
  v_direction := 'credit';
  v_desc := 'Transfer to cash wallet';
END IF;

UPDATE portfolios SET cash_balance = v_new_cash, trading_balance = v_new_trading WHERE user_id = v_user_id;

SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
IF v_wallet IS NULL THEN
  PERFORM ensure_wallet();
  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
END IF;

UPDATE wallets
SET available_balance = v_new_cash,
    total_balance = v_new_cash + v_new_trading,
    updated_at = now()
WHERE user_id = v_user_id;

v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
VALUES (v_user_id, v_tx_id, v_tx_type, p_amount, 'USD', 'completed', v_desc, v_direction, v_new_cash);

RETURN jsonb_build_object('success', true, 'new_cash', v_new_cash, 'new_trading', v_new_trading, 'tx_id', v_tx_id);
END;
$function$;

-- 1e. admin_adjust_balance(p_user_id uuid, p_amount numeric, p_reason text)
CREATE OR REPLACE FUNCTION public.admin_adjust_balance(p_user_id uuid, p_amount numeric, p_reason text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
v_prev numeric;
v_new numeric;
v_wallet wallets%ROWTYPE;
v_new_account_number text;
v_direction text;
v_tx_type text;
BEGIN
IF NOT is_admin_user() THEN
  RAISE EXCEPTION 'Permission denied: admin only';
END IF;

SELECT cash_balance INTO v_prev
FROM portfolios WHERE user_id = p_user_id;

IF v_prev IS NULL THEN
  RAISE EXCEPTION 'Portfolio not found for user %', p_user_id;
END IF;

v_new := v_prev + p_amount;

UPDATE portfolios SET cash_balance = v_new WHERE user_id = p_user_id;

-- Sync the wallets table so the dashboard reflects the change
SELECT * INTO v_wallet FROM wallets WHERE user_id = p_user_id;

IF NOT FOUND THEN
  -- Mirror ensure_wallet: create a wallet row if none exists
  v_new_account_number := 'SH' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  INSERT INTO wallets (user_id, account_number, currency, available_balance, total_balance, total_deposits, total_withdrawals)
  VALUES (p_user_id, v_new_account_number, 'USD', v_new, v_new, CASE WHEN p_amount > 0 THEN p_amount ELSE 0 END, CASE WHEN p_amount < 0 THEN -p_amount ELSE 0 END)
  RETURNING * INTO v_wallet;
ELSE
  UPDATE wallets
  SET
    available_balance = v_wallet.available_balance + p_amount,
    total_balance = v_wallet.total_balance + p_amount,
    total_deposits = CASE WHEN p_amount > 0 THEN v_wallet.total_deposits + p_amount ELSE v_wallet.total_deposits END,
    total_withdrawals = CASE WHEN p_amount < 0 THEN v_wallet.total_withdrawals + (-p_amount) ELSE v_wallet.total_withdrawals END,
    updated_at = now()
  WHERE user_id = p_user_id
  RETURNING * INTO v_wallet;
END IF;

-- Insert a wallet_transactions ledger row
v_direction := CASE WHEN p_amount >= 0 THEN 'credit' ELSE 'debit' END;
v_tx_type := CASE WHEN p_amount >= 0 THEN 'deposit' ELSE 'withdrawal' END;

INSERT INTO wallet_transactions (user_id, type, amount, currency, status, description, direction, balance_after)
VALUES (p_user_id, v_tx_type, p_amount, v_wallet.currency, 'completed', p_reason, v_direction, v_wallet.available_balance);

INSERT INTO balance_adjustments (user_id, admin_id, amount, reason, previous_balance, new_balance)
VALUES (p_user_id, auth.uid(), p_amount, p_reason, v_prev, v_new);

PERFORM admin_log_activity('balance_adjustment', p_user_id,
  jsonb_build_object('amount', p_amount, 'reason', p_reason, 'previous', v_prev, 'new', v_new));

RETURN v_new;
END;
$function$;

-- =====================================================
-- Fix 2: Ambiguous column references in RETURNS TABLE functions
-- When a function has RETURNS TABLE(column_name type, ...),
-- PL/pgSQL creates output variables with those names. Unqualified
-- column references in the SELECT body clash with those variables.
-- Fix: qualify all column references with table aliases.
-- =====================================================

-- 2a. get_trading_settings()
CREATE OR REPLACE FUNCTION public.get_trading_settings()
RETURNS TABLE(trading_enabled boolean, supported_categories text[], default_fee_bps numeric, default_commission_bps numeric, crypto_spread_bps numeric, other_spread_bps numeric, min_order_size numeric, max_order_size numeric, default_leverage integer, max_leverage integer, leverage_per_category jsonb, margin_per_category jsonb)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
RETURN QUERY SELECT
  ts.trading_enabled, ts.supported_categories, ts.default_fee_bps, ts.default_commission_bps,
  ts.crypto_spread_bps, ts.other_spread_bps, ts.min_order_size, ts.max_order_size,
  ts.default_leverage, ts.max_leverage, ts.leverage_per_category, ts.margin_per_category
FROM trading_settings ts
WHERE ts.id = 1;
END;
$function$;

-- 2b. get_wallet_settings()
CREATE OR REPLACE FUNCTION public.get_wallet_settings()
RETURNS TABLE(deposits_enabled boolean, withdrawals_enabled boolean, transfers_enabled boolean, supported_fiat_currencies text[], supported_crypto_currencies text[], min_deposit numeric, max_deposit numeric, min_withdrawal numeric, max_withdrawal numeric, min_transfer numeric, max_transfer numeric, deposit_fee_bps numeric, withdrawal_fee_bps numeric, transfer_fee_bps numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
RETURN QUERY SELECT
  ws.deposits_enabled, ws.withdrawals_enabled, ws.transfers_enabled,
  ws.supported_fiat_currencies, ws.supported_crypto_currencies,
  ws.min_deposit, ws.max_deposit, ws.min_withdrawal, ws.max_withdrawal,
  ws.min_transfer, ws.max_transfer,
  ws.deposit_fee_bps, ws.withdrawal_fee_bps, ws.transfer_fee_bps
FROM wallet_settings ws
WHERE ws.id = 1;
END;
$function$;

-- 2c. get_my_holdings()
CREATE OR REPLACE FUNCTION public.get_my_holdings()
RETURNS TABLE(id uuid, symbol text, name text, category text, quantity numeric, entry_price numeric, current_price_override numeric, pnl_override numeric, is_active boolean, sort_order integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
RETURN QUERY SELECT
  ph.id, ph.symbol, ph.name, ph.category, ph.quantity, ph.entry_price,
  ph.current_price_override, ph.pnl_override, ph.is_active, ph.sort_order
FROM portfolio_holdings ph
WHERE ph.user_id = auth.uid() AND ph.is_active = true
ORDER BY ph.sort_order, ph.symbol;
END;
$function$;

-- Re-grant EXECUTE to authenticated (CREATE OR REPLACE preserves grants, but be safe)
GRANT EXECUTE ON FUNCTION public.ensure_wallet() TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_deposit(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_withdrawal(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_transfer(numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trading_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_wallet_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_holdings() TO authenticated;
