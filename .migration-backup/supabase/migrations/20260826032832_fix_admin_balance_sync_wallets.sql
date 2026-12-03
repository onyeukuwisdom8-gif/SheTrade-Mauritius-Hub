/*
# Fix admin balance adjustment to sync wallets table

## Problem
The `admin_adjust_balance` function only updated `portfolios.cash_balance`,
but the user dashboard reads balance from `wallets.available_balance` (via
`ensure_wallet`).  This meant admin balance adjustments never appeared on
the user's dashboard.

## Changes
1. Recreate `admin_adjust_balance` to ALSO update the `wallets` table:
   - `available_balance` and `total_balance` are adjusted by the same amount.
   - `total_deposits` is increased when adding, `total_withdrawals` when subtracting.
   - `updated_at` is bumped.
2. If no wallet row exists yet, we create one (mirroring `ensure_wallet` logic).
3. A `wallet_transactions` ledger row is inserted so the adjustment shows in history.
*/

CREATE OR REPLACE FUNCTION public.admin_adjust_balance(
  p_user_id uuid,
  p_amount numeric,
  p_reason text
) RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
    v_new_account_number := 'SH' || UPPER(substr(encode(gen_random_bytes(8), 'hex'), 1, 10));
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
$$;

GRANT EXECUTE ON FUNCTION public.admin_adjust_balance TO authenticated;
