/*
# Fix admin_adjust_balance notification type

## Problem
The `admin_adjust_balance` function called `notify_user` with type `'deposit_success'`
for credits, but the `notifications` table has a CHECK constraint that only allows
`'info'`, `'success'`, `'warning'`, `'error'`. The invalid type caused the INSERT to
fail, which aborted the entire function and rolled back the balance adjustment —
so admins could not adjust customer balances.

## Fix
Replace the `'deposit_success'` type with `'success'` (already allowed by the
constraint). Debits already used `'error'`, which is valid, but `'warning'` is
more appropriate for a deduction, so that is updated too.

## No other changes
- No table structure changes.
- No RLS / policy changes.
- All existing balance-adjustment logic (portfolio, wallet, transactions, activity
  logs) is preserved exactly.
*/

CREATE OR REPLACE FUNCTION public.admin_adjust_balance(p_user_id uuid, p_amount numeric, p_reason text)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_current numeric;
  v_new numeric;
  v_requester uuid;
  v_direction text;
  v_title text;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  SELECT cash_balance INTO v_current FROM public.portfolios WHERE user_id = p_user_id;
  IF v_current IS NULL THEN RAISE EXCEPTION 'Portfolio not found for user'; END IF;

  v_new := v_current + p_amount;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'Insufficient balance for this adjustment';
  END IF;

  UPDATE public.portfolios SET cash_balance = v_new WHERE user_id = p_user_id;

  UPDATE public.wallets
  SET available_balance = GREATEST(available_balance + p_amount, 0),
      total_balance = GREATEST(total_balance + p_amount, 0),
      total_deposits = CASE WHEN p_amount > 0 THEN total_deposits + p_amount ELSE total_deposits END,
      updated_at = now()
  WHERE user_id = p_user_id;

  INSERT INTO public.wallet_transactions (user_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (
    p_user_id,
    CASE WHEN p_amount > 0 THEN 'deposit' ELSE 'withdraw' END,
    ABS(p_amount),
    'USD',
    'completed',
    'Admin balance adjustment: ' || p_reason,
    CASE WHEN p_amount > 0 THEN 'credit' ELSE 'debit' END,
    v_new
  );

  INSERT INTO public.balance_adjustments (user_id, admin_id, amount, reason, previous_balance, new_balance)
  VALUES (p_user_id, v_requester, p_amount, p_reason, v_current, v_new);

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (
    v_requester, 'adjust_balance', p_user_id,
    jsonb_build_object(
      'amount', p_amount,
      'reason', p_reason,
      'previous_balance', v_current,
      'new_balance', v_new
    )
  );

  v_direction := CASE WHEN p_amount > 0 THEN 'credited to' ELSE 'deducted from' END;
  v_title := CASE WHEN p_amount > 0 THEN 'Balance Added' ELSE 'Balance Deducted' END;

  PERFORM public.notify_user(
    p_user_id,
    CASE WHEN p_amount > 0 THEN 'success' ELSE 'warning' END,
    v_title,
    'Your account balance has been ' || v_direction || ' by $' || ABS(p_amount) || '. Reason: ' || p_reason || '. New balance: $' || v_new
  );

  RETURN v_new;
END;
$function$;
