/*
# Fix balance state synchronization and admin function reliability

## Problems
1. `ensure_wallet` creates wallets with default balance 0, but the real
   balance lives in `portfolios.cash_balance`. The dashboard reads from
   `wallets` via `ensure_wallet`, while the Wallet tab reads from
   `portfolios` — two sources of truth that diverge.
2. Admin RPC functions raise exceptions without logging, making failures
   hard to diagnose.
3. Deposits are handled client-side with no server-side validation.

## Changes
1. `ensure_wallet` now syncs `available_balance` and `total_balance` from
   the portfolio on every call, so the wallet always reflects the correct
   balance.
2. Add `process_deposit`, `process_withdrawal`, `process_transfer` RPCs for
   real backend transaction flows with server-side validation.
3. Revoke EXECUTE from anon on all admin SECURITY DEFINER functions.
*/

-- =============================================================
-- 1. Fix ensure_wallet to sync from portfolio
-- =============================================================
CREATE OR REPLACE FUNCTION public.ensure_wallet()
RETURNS public.wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  new_account_number := 'SH' || UPPER(substr(encode(gen_random_bytes(8), 'hex'), 1, 10));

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
$$;

GRANT EXECUTE ON FUNCTION public.ensure_wallet TO authenticated;

-- =============================================================
-- 2. process_deposit — real backend deposit flow
-- =============================================================
CREATE OR REPLACE FUNCTION public.process_deposit(
  p_amount numeric,
  p_method text DEFAULT 'wallet',
  p_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_user_id, v_tx_id, 'deposit', p_amount, 'USD', 'completed',
    COALESCE(p_description, 'Wallet deposit'), 'credit', v_new_cash);

  RETURN jsonb_build_object('success', true, 'new_balance', v_new_cash, 'tx_id', v_tx_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_deposit TO authenticated;

-- =============================================================
-- 3. process_withdrawal — real backend withdrawal flow
-- =============================================================
CREATE OR REPLACE FUNCTION public.process_withdrawal(
  p_amount numeric,
  p_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_user_id, v_tx_id, 'withdraw', p_amount, 'USD', 'completed',
    COALESCE(p_description, 'Wallet withdrawal'), 'debit', v_new_cash);

  RETURN jsonb_build_object('success', true, 'new_balance', v_new_cash, 'tx_id', v_tx_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_withdrawal TO authenticated;

-- =============================================================
-- 4. process_transfer — real backend transfer flow
-- =============================================================
CREATE OR REPLACE FUNCTION public.process_transfer(
  p_amount numeric,
  p_direction text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(encode(gen_random_bytes(4), 'hex'), 1, 6));

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_user_id, v_tx_id, v_tx_type, p_amount, 'USD', 'completed', v_desc, v_direction, v_new_cash);

  RETURN jsonb_build_object('success', true, 'new_cash', v_new_cash, 'new_trading', v_new_trading, 'tx_id', v_tx_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.process_transfer TO authenticated;

-- =============================================================
-- 5. Revoke EXECUTE from anon on all admin SECURITY DEFINER functions
-- =============================================================
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_account_lock(uuid, boolean, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_withdrawal_lock(uuid, boolean, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_deposit_status(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_send_message(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_unread_count() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_customers() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_activity_logs(int, int) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_notification(uuid, text, text, text, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_toggle_notification_publish(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_notification(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_save_settings(jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_instrument(text, text, text, numeric, numeric, numeric, boolean, numeric, boolean, int) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_instrument(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_all_instruments() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_log_activity(text, uuid, jsonb) FROM anon;
