/*
# Prevent negative balance in admin_adjust_balance

1. Changes
   - Recreate `admin_adjust_balance` to reject adjustments that would result in a negative cash balance.
   - When subtracting (p_amount < 0), if v_prev + p_amount < 0, raise an exception with a clear message.
   - All other behavior (wallet sync, ledger entry, activity log) is preserved from the prior version.
2. Security
   - No RLS or policy changes. Function remains SECURITY DEFINER, EXECUTE granted to authenticated only.
*/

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

  IF p_amount = 0 THEN
    RAISE EXCEPTION 'Adjustment amount must be non-zero';
  END IF;

  SELECT cash_balance INTO v_prev
  FROM portfolios WHERE user_id = p_user_id;

  IF v_prev IS NULL THEN
    RAISE EXCEPTION 'Portfolio not found for user %', p_user_id;
  END IF;

  v_new := v_prev + p_amount;

  IF v_new < 0 THEN
    RAISE EXCEPTION 'Insufficient balance: current $%, attempted adjustment $%, result would be $%',
      v_prev, p_amount, v_new;
  END IF;

  UPDATE portfolios SET cash_balance = v_new WHERE user_id = p_user_id;

  -- Sync the wallets table so the dashboard reflects the change
  SELECT * INTO v_wallet FROM wallets WHERE user_id = p_user_id;

  IF NOT FOUND THEN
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

-- Re-grant execute (CREATE OR REPLACE preserves grants, but be safe)
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) FROM PUBLIC;