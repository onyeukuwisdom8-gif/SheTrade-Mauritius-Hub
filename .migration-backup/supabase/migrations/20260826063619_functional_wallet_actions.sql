/*
# Functional Wallet Actions: Deposit, Withdraw, Transfer

## Overview
Makes wallet actions fully functional (not demo):
1. deposit_requests table — user submits deposit with payment method, admin approves to credit balance
2. request_deposit() — creates pending deposit request
3. admin_approve_deposit() — credits user balance, marks completed
4. admin_deny_deposit() — marks denied
5. request_withdrawal() — deducts balance immediately, creates pending withdrawal request
6. Fix admin_deny_withdrawal() — now refunds the deducted balance
7. process_user_transfer() — transfer to another user by email/username
8. Add tx_id, direction, balance_after columns to wallet_transactions if missing
*/

-- 1. Ensure wallet_transactions has all needed columns
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS tx_id text;
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS direction text DEFAULT 'credit';
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS balance_after numeric;
ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS reference_id uuid;

-- 2. deposit_requests table
CREATE TABLE IF NOT EXISTS deposit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'USD',
  method text NOT NULL CHECK (method IN ('bank', 'crypto')),
  method_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'completed')),
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  denied_reason text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE deposit_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_deposit_requests" ON deposit_requests;
CREATE POLICY "select_deposit_requests"
  ON deposit_requests FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user());

DROP POLICY IF EXISTS "insert_deposit_requests" ON deposit_requests;
CREATE POLICY "insert_deposit_requests"
  ON deposit_requests FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_deposit_requests" ON deposit_requests;
CREATE POLICY "update_deposit_requests"
  ON deposit_requests FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user())
  WITH CHECK (auth.uid() = user_id OR is_admin_user());

CREATE INDEX IF NOT EXISTS idx_deposit_requests_user_id ON deposit_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_deposit_requests_status ON deposit_requests(status);

-- 3. request_deposit(p_amount, p_method, p_method_details)
CREATE OR REPLACE FUNCTION public.request_deposit(
  p_amount numeric,
  p_method text,
  p_method_details jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_request_id uuid;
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

  IF p_method NOT IN ('bank', 'crypto') THEN
    RAISE EXCEPTION 'Invalid payment method';
  END IF;

  INSERT INTO deposit_requests (user_id, amount, currency, method, method_details, status)
  VALUES (v_user_id, p_amount, 'USD', p_method, p_method_details, 'pending')
  RETURNING id INTO v_request_id;

  RETURN jsonb_build_object('success', true, 'request_id', v_request_id, 'status', 'pending');
END;
$function$;

-- 4. admin_approve_deposit(p_id)
CREATE OR REPLACE FUNCTION public.admin_approve_deposit(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_portfolio portfolios%ROWTYPE;
  v_wallet wallets%ROWTYPE;
  v_new_cash numeric;
  v_tx_id text;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount, status INTO v_user_id, v_amount
  FROM deposit_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Deposit request not found';
  END IF;

  IF (SELECT status FROM deposit_requests WHERE id = p_id) != 'pending' THEN
    RAISE EXCEPTION 'Deposit request is not pending';
  END IF;

  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
  IF v_portfolio IS NULL THEN
    RAISE EXCEPTION 'Portfolio not found';
  END IF;

  v_new_cash := v_portfolio.cash_balance + v_amount;

  UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  IF v_wallet IS NULL THEN
    PERFORM ensure_wallet();
    SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  END IF;

  UPDATE wallets
  SET available_balance = v_new_cash,
      total_balance = v_new_cash + COALESCE(v_portfolio.trading_balance, 0),
      total_deposits = COALESCE(v_wallet.total_deposits, 0) + v_amount,
      updated_at = now()
  WHERE user_id = v_user_id;

  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after, reference_id)
  VALUES (v_user_id, v_tx_id, 'deposit', v_amount, 'USD', 'completed', 'Deposit approved by admin', 'credit', v_new_cash, p_id);

  UPDATE deposit_requests
  SET status = 'completed', approved_by = auth.uid(), approved_at = now(), updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('deposit_approve', v_user_id,
    jsonb_build_object('amount', v_amount, 'request_id', p_id));
END;
$function$;

-- 5. admin_deny_deposit(p_id, p_reason)
CREATE OR REPLACE FUNCTION public.admin_deny_deposit(p_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM deposit_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Deposit request not found';
  END IF;

  IF (SELECT status FROM deposit_requests WHERE id = p_id) != 'pending' THEN
    RAISE EXCEPTION 'Deposit request is not pending';
  END IF;

  UPDATE deposit_requests
  SET status = 'denied', denied_reason = p_reason, updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('deposit_deny', v_user_id,
    jsonb_build_object('amount', v_amount, 'reason', p_reason));
END;
$function$;

-- 6. request_withdrawal(p_amount, p_method, p_destination_details)
-- Deducts balance IMMEDIATELY and creates pending withdrawal request
CREATE OR REPLACE FUNCTION public.request_withdrawal(
  p_amount numeric,
  p_method text,
  p_destination_details jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_portfolio portfolios%ROWTYPE;
  v_wallet wallets%ROWTYPE;
  v_new_cash numeric;
  v_tx_id text;
  v_request_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid withdrawal amount';
  END IF;

  IF p_method NOT IN ('bank', 'crypto') THEN
    RAISE EXCEPTION 'Invalid withdrawal method';
  END IF;

  -- Check withdrawal lock
  PERFORM 1 FROM withdrawal_locks WHERE user_id = v_user_id AND locked = true;
  IF FOUND THEN
    RAISE EXCEPTION 'Your withdrawals are currently locked. Please contact support.';
  END IF;

  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
  IF v_portfolio IS NULL THEN
    RAISE EXCEPTION 'Portfolio not found';
  END IF;

  IF p_amount > v_portfolio.cash_balance THEN
    RAISE EXCEPTION 'Insufficient cash balance';
  END IF;

  -- Deduct immediately
  v_new_cash := v_portfolio.cash_balance - p_amount;
  UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

  -- Sync wallet
  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  IF v_wallet IS NULL THEN
    PERFORM ensure_wallet();
    SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  END IF;

  UPDATE wallets
  SET available_balance = v_new_cash,
      total_balance = v_new_cash + COALESCE(v_portfolio.trading_balance, 0),
      total_withdrawals = COALESCE(v_wallet.total_withdrawals, 0) + p_amount,
      updated_at = now()
  WHERE user_id = v_user_id;

  -- Create withdrawal request (pending)
  INSERT INTO withdrawal_requests (user_id, amount, currency, method, destination_details, status)
  VALUES (v_user_id, p_amount, 'USD', p_method, p_destination_details, 'pending')
  RETURNING id INTO v_request_id;

  -- Log the pending withdrawal transaction
  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after, reference_id)
  VALUES (v_user_id, v_tx_id, 'withdraw', p_amount, 'USD', 'pending', 'Withdrawal request pending approval', 'debit', v_new_cash, v_request_id);

  RETURN jsonb_build_object('success', true, 'request_id', v_request_id, 'new_balance', v_new_cash, 'tx_id', v_tx_id);
END;
$function$;

-- 7. Fix admin_deny_withdrawal — now refunds the balance
CREATE OR REPLACE FUNCTION public.admin_deny_withdrawal(
  p_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_portfolio portfolios%ROWTYPE;
  v_wallet wallets%ROWTYPE;
  v_new_cash numeric;
  v_tx_id text;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount, status INTO v_user_id, v_amount
  FROM withdrawal_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

  IF (SELECT status FROM withdrawal_requests WHERE id = p_id) != 'pending' THEN
    RAISE EXCEPTION 'Withdrawal request is not pending';
  END IF;

  -- Refund the balance
  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
  IF v_portfolio IS NULL THEN
    RAISE EXCEPTION 'Portfolio not found';
  END IF;

  v_new_cash := v_portfolio.cash_balance + v_amount;
  UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

  -- Sync wallet
  SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  IF v_wallet IS NULL THEN
    PERFORM ensure_wallet();
    SELECT * INTO v_wallet FROM wallets WHERE user_id = v_user_id;
  END IF;

  UPDATE wallets
  SET available_balance = v_new_cash,
      total_balance = v_new_cash + COALESCE(v_portfolio.trading_balance, 0),
      total_withdrawals = GREATEST(COALESCE(v_wallet.total_withdrawals, 0) - v_amount, 0),
      updated_at = now()
  WHERE user_id = v_user_id;

  -- Log the refund transaction
  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after, reference_id)
  VALUES (v_user_id, v_tx_id, 'deposit', v_amount, 'USD', 'completed', 'Withdrawal denied - refund', 'credit', v_new_cash, p_id);

  -- Update withdrawal request status
  UPDATE withdrawal_requests
  SET status = 'denied', denied_reason = p_reason, updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('withdrawal_deny', v_user_id,
    jsonb_build_object('amount', v_amount, 'reason', p_reason, 'refunded', true));
END;
$function$;

-- 8. Fix admin_approve_withdrawal — mark transaction completed
CREATE OR REPLACE FUNCTION public.admin_approve_withdrawal(
  p_id uuid,
  p_verification_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_method text;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount, method, status INTO v_user_id, v_amount, v_method
  FROM withdrawal_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

  IF (SELECT status FROM withdrawal_requests WHERE id = p_id) != 'pending' THEN
    RAISE EXCEPTION 'Withdrawal request is not pending';
  END IF;

  -- Update the existing pending wallet_transaction to completed
  UPDATE wallet_transactions
  SET status = 'completed', description = 'Withdrawal approved'
  WHERE reference_id = p_id AND type = 'withdraw';

  UPDATE withdrawal_requests
  SET status = 'approved',
      verified = true,
      verification_code = p_verification_code,
      approved_by = auth.uid(),
      approved_at = now(),
      updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('withdrawal_approve', v_user_id,
    jsonb_build_object('amount', v_amount, 'method', v_method, 'verification_code', p_verification_code));
END;
$function$;

-- 9. admin_complete_withdrawal — mark as completed
CREATE OR REPLACE FUNCTION public.admin_complete_withdrawal(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM withdrawal_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

  IF (SELECT status FROM withdrawal_requests WHERE id = p_id) != 'approved' THEN
    RAISE EXCEPTION 'Withdrawal must be approved first';
  END IF;

  UPDATE withdrawal_requests
  SET status = 'completed', updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('withdrawal_complete', v_user_id,
    jsonb_build_object('amount', v_amount));
END;
$function$;

-- 10. process_user_transfer(p_amount, p_recipient_identifier)
-- Transfer to another user by email or username
CREATE OR REPLACE FUNCTION public.process_user_transfer(
  p_amount numeric,
  p_recipient_identifier text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_sender_id uuid := auth.uid();
  v_recipient_id uuid;
  v_sender_portfolio portfolios%ROWTYPE;
  v_recipient_portfolio portfolios%ROWTYPE;
  v_sender_wallet wallets%ROWTYPE;
  v_recipient_wallet wallets%ROWTYPE;
  v_sender_new numeric;
  v_recipient_new numeric;
  v_tx_id text;
BEGIN
  IF v_sender_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Invalid transfer amount';
  END IF;

  -- Find recipient by email (from auth.users) or username (from profiles)
  SELECT au.id INTO v_recipient_id
  FROM auth.users au
  WHERE au.email = p_recipient_identifier
  LIMIT 1;

  IF v_recipient_id IS NULL THEN
    SELECT id INTO v_recipient_id FROM profiles
    WHERE username = p_recipient_identifier
    LIMIT 1;
  END IF;

  IF v_recipient_id IS NULL THEN
    RAISE EXCEPTION 'Recipient not found';
  END IF;

  IF v_recipient_id = v_sender_id THEN
    RAISE EXCEPTION 'Cannot transfer to yourself';
  END IF;

  -- Check sender balance
  SELECT * INTO v_sender_portfolio FROM portfolios WHERE user_id = v_sender_id;
  IF v_sender_portfolio IS NULL THEN
    RAISE EXCEPTION 'Your portfolio not found';
  END IF;

  IF p_amount > v_sender_portfolio.cash_balance THEN
    RAISE EXCEPTION 'Insufficient cash balance';
  END IF;

  -- Check recipient portfolio
  SELECT * INTO v_recipient_portfolio FROM portfolios WHERE user_id = v_recipient_id;
  IF v_recipient_portfolio IS NULL THEN
    RAISE EXCEPTION 'Recipient portfolio not found';
  END IF;

  -- Perform transfer
  v_sender_new := v_sender_portfolio.cash_balance - p_amount;
  v_recipient_new := v_recipient_portfolio.cash_balance + p_amount;

  UPDATE portfolios SET cash_balance = v_sender_new WHERE user_id = v_sender_id;
  UPDATE portfolios SET cash_balance = v_recipient_new WHERE user_id = v_recipient_id;

  -- Sync wallets
  SELECT * INTO v_sender_wallet FROM wallets WHERE user_id = v_sender_id;
  IF v_sender_wallet IS NULL THEN
    PERFORM ensure_wallet();
    SELECT * INTO v_sender_wallet FROM wallets WHERE user_id = v_sender_id;
  END IF;
  UPDATE wallets
  SET available_balance = v_sender_new,
      total_balance = v_sender_new + COALESCE(v_sender_portfolio.trading_balance, 0),
      updated_at = now()
  WHERE user_id = v_sender_id;

  SELECT * INTO v_recipient_wallet FROM wallets WHERE user_id = v_recipient_id;
  IF v_recipient_wallet IS NULL THEN
    PERFORM ensure_wallet();
    SELECT * INTO v_recipient_wallet FROM wallets WHERE user_id = v_recipient_id;
  END IF;
  UPDATE wallets
  SET available_balance = v_recipient_new,
      total_balance = v_recipient_new + COALESCE(v_recipient_portfolio.trading_balance, 0),
      updated_at = now()
  WHERE user_id = v_recipient_id;

  -- Log transactions for both parties
  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_sender_id, v_tx_id, 'transfer_out', p_amount, 'USD', 'completed',
    'Transfer to ' || p_recipient_identifier, 'debit', v_sender_new);

  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_recipient_id, v_tx_id, 'transfer_in', p_amount, 'USD', 'completed',
    'Transfer from another user', 'credit', v_recipient_new);

  RETURN jsonb_build_object('success', true, 'new_balance', v_sender_new, 'recipient_id', v_recipient_id);
END;
$function$;

-- 11. admin_get_deposit_requests — for admin panel
CREATE OR REPLACE FUNCTION public.admin_get_deposit_requests()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  amount numeric,
  currency text,
  method text,
  method_details jsonb,
  status text,
  denied_reason text,
  created_at timestamptz,
  updated_at timestamptz,
  user_name text,
  user_email text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT
    dr.id,
    dr.user_id,
    dr.amount,
    dr.currency,
    dr.method,
    dr.method_details,
    dr.status,
    dr.denied_reason,
    dr.created_at,
    dr.updated_at,
    COALESCE((SELECT p.first_name || ' ' || p.last_name FROM profiles p WHERE p.id = dr.user_id), '') AS user_name,
    COALESCE((SELECT au.email FROM auth.users au WHERE au.id = dr.user_id), '') AS user_email
  FROM deposit_requests dr
  ORDER BY dr.created_at DESC;
$$;

-- Grant execute on all new/modified functions
GRANT EXECUTE ON FUNCTION public.request_deposit(numeric, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_withdrawal(numeric, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_user_transfer(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_deposit(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_deny_deposit(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_deposit_requests() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.request_deposit(numeric, text, jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.request_withdrawal(numeric, text, jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_user_transfer(numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_approve_deposit(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_deny_deposit(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_deposit_requests() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.request_deposit(numeric, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.request_withdrawal(numeric, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_user_transfer(numeric, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_approve_deposit(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_deny_deposit(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_deposit_requests() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) FROM PUBLIC;