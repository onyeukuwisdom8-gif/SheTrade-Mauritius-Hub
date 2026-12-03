/*
# Real-time user notification system for admin actions

## Purpose
When an admin performs any action affecting a user (deposit approval/denial,
withdrawal approval/denial, balance adjustment, profile update, account
lock/unlock, withdrawal lock/unlock), the affected user should receive a
notification that appears in their Notifications tab — with realtime updates.

## Changes

### 1. notify_user() helper function
A SECURITY DEFINER function that inserts a notification row for a specific
user. Callable by other SECURITY DEFINER admin functions internally (they
all run as the same owner, so they can call each other).

### 2. Modify admin RPC functions to call notify_user()
Each user-affecting admin function now inserts a notification after
completing its primary operation:
- admin_approve_deposit -> "Deposit Approved" notification
- admin_deny_deposit -> "Deposit Denied" notification
- admin_approve_withdrawal -> "Withdrawal Approved" notification
- admin_deny_withdrawal -> "Withdrawal Denied" notification
- admin_complete_withdrawal -> "Withdrawal Completed" notification
- admin_adjust_balance -> "Balance Adjusted" notification
- admin_update_profile -> "Profile Updated" notification
- admin_set_account_lock -> "Account Lock Updated" notification
- admin_set_withdrawal_lock -> "Withdrawal Lock Updated" notification

## Security
- notify_user() is SECURITY DEFINER with search_path = 'public'
- Only callable by authenticated users (EXECUTE granted to authenticated)
- Admin RPC functions already check is_admin internally before proceeding
*/

-- 1. Create notify_user() helper function
CREATE OR REPLACE FUNCTION public.notify_user(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_body text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.notifications (user_id, type, title, body, read)
  VALUES (p_user_id, p_type, p_title, p_body, false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.notify_user(uuid, text, text, text) TO authenticated;

-- 2. Modify admin_approve_deposit to notify user
CREATE OR REPLACE FUNCTION public.admin_approve_deposit(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_new_balance numeric;
  v_requester uuid;
BEGIN
  -- Verify caller is admin
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN
    RAISE EXCEPTION 'Permission denied: admin access required';
  END IF;

  -- Get deposit request details
  SELECT user_id, amount INTO v_user_id, v_amount
  FROM public.deposit_requests
  WHERE id = p_id AND status = 'pending';

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Deposit request not found or already processed';
  END IF;

  -- Credit balance
  UPDATE public.portfolios
  SET cash_balance = cash_balance + v_amount
  WHERE user_id = v_user_id;

  SELECT cash_balance INTO v_new_balance FROM public.portfolios WHERE user_id = v_user_id;

  -- Update wallet
  UPDATE public.wallets
  SET available_balance = available_balance + v_amount,
      total_balance = total_balance + v_amount,
      total_deposits = total_deposits + v_amount,
      updated_at = now()
  WHERE user_id = v_user_id;

  -- Record transaction
  INSERT INTO public.wallet_transactions (user_id, type, amount, currency, status, description, direction, balance_after)
  VALUES (v_user_id, 'deposit', v_amount, 'USD', 'completed', 'Deposit approved by admin', 'credit', v_new_balance);

  -- Update request status
  UPDATE public.deposit_requests
  SET status = 'completed', updated_at = now()
  WHERE id = p_id;

  -- Log activity
  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'approve_deposit', v_user_id, 'Approved deposit of $' || v_amount);

  -- Notify user
  PERFORM public.notify_user(
    v_user_id,
    'deposit_success',
    'Deposit Approved',
    'Your deposit of $' || v_amount || ' has been approved and credited to your account. New balance: $' || v_new_balance
  );
END;
$function$;

-- 3. Modify admin_deny_deposit to notify user
CREATE OR REPLACE FUNCTION public.admin_deny_deposit(p_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM public.deposit_requests WHERE id = p_id AND status = 'pending';
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Deposit request not found or already processed'; END IF;

  UPDATE public.deposit_requests
  SET status = 'denied', denied_reason = p_reason, updated_at = now()
  WHERE id = p_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'deny_deposit', v_user_id, 'Denied deposit of $' || v_amount || ': ' || p_reason);

  PERFORM public.notify_user(
    v_user_id,
    'error',
    'Deposit Request Denied',
    'Your deposit request of $' || v_amount || ' was denied. Reason: ' || p_reason
  );
END;
$function$;

-- 4. Modify admin_approve_withdrawal to notify user
CREATE OR REPLACE FUNCTION public.admin_approve_withdrawal(p_id uuid, p_verification_code text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM public.withdrawal_requests WHERE id = p_id AND status = 'pending';
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Withdrawal request not found or already processed'; END IF;

  UPDATE public.withdrawal_requests
  SET status = 'approved', verified = true, verification_code = p_verification_code,
      approved_by = v_requester, approved_at = now(), updated_at = now()
  WHERE id = p_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'approve_withdrawal', v_user_id, 'Approved withdrawal of $' || v_amount);

  PERFORM public.notify_user(
    v_user_id,
    'withdrawal_success',
    'Withdrawal Approved',
    'Your withdrawal request of $' || v_amount || ' has been approved and is being processed.'
  );
END;
$function$;

-- 5. Modify admin_deny_withdrawal to notify user
CREATE OR REPLACE FUNCTION public.admin_deny_withdrawal(p_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_requester uuid;
  v_new_balance numeric;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM public.withdrawal_requests WHERE id = p_id AND status = 'pending';
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Withdrawal request not found or already processed'; END IF;

  -- Refund the withdrawn amount back to user balance
  UPDATE public.portfolios
  SET cash_balance = cash_balance + v_amount
  WHERE user_id = v_user_id;

  SELECT cash_balance INTO v_new_balance FROM public.portfolios WHERE user_id = v_user_id;

  UPDATE public.wallets
  SET available_balance = available_balance + v_amount,
      total_balance = total_balance + v_amount,
      updated_at = now()
  WHERE user_id = v_user_id;

  UPDATE public.withdrawal_requests
  SET status = 'denied', denied_reason = p_reason, updated_at = now()
  WHERE id = p_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'deny_withdrawal', v_user_id, 'Denied withdrawal of $' || v_amount || ': ' || p_reason);

  PERFORM public.notify_user(
    v_user_id,
    'error',
    'Withdrawal Request Denied',
    'Your withdrawal request of $' || v_amount || ' was denied. Reason: ' || p_reason || '. The funds have been returned to your account.'
  );
END;
$function$;

-- 6. Modify admin_complete_withdrawal to notify user
CREATE OR REPLACE FUNCTION public.admin_complete_withdrawal(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  SELECT user_id, amount INTO v_user_id, v_amount
  FROM public.withdrawal_requests WHERE id = p_id AND status = 'approved';
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Withdrawal request not found or not in approved state'; END IF;

  UPDATE public.withdrawal_requests
  SET status = 'completed', updated_at = now()
  WHERE id = p_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'complete_withdrawal', v_user_id, 'Marked withdrawal of $' || v_amount || ' as completed');

  PERFORM public.notify_user(
    v_user_id,
    'withdrawal_success',
    'Withdrawal Completed',
    'Your withdrawal of $' || v_amount || ' has been completed. The funds have been sent to your account.'
  );
END;
$function$;

-- 7. Modify admin_adjust_balance to notify user
CREATE OR REPLACE FUNCTION public.admin_adjust_balance(
  p_user_id uuid,
  p_amount numeric,
  p_reason text
)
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
  VALUES (v_requester, 'adjust_balance', p_user_id,
    'Adjusted balance by $' || p_amount || ': ' || p_reason);

  v_direction := CASE WHEN p_amount > 0 THEN 'credited to' ELSE 'deducted from' END;
  v_title := CASE WHEN p_amount > 0 THEN 'Balance Added' ELSE 'Balance Deducted' END;

  PERFORM public.notify_user(
    p_user_id,
    CASE WHEN p_amount > 0 THEN 'deposit_success' ELSE 'error' END,
    v_title,
    'Your account balance has been ' || v_direction || ' by $' || ABS(p_amount) || '. Reason: ' || p_reason || '. New balance: $' || v_new
  );

  RETURN v_new;
END;
$function$;

-- 8. Modify admin_update_profile to notify user
CREATE OR REPLACE FUNCTION public.admin_update_profile(
  target_user_id uuid,
  p_first_name text,
  p_last_name text,
  p_username text,
  p_phone text,
  p_country text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  UPDATE public.profiles
  SET first_name = p_first_name, last_name = p_last_name, username = p_username,
      phone = p_phone, country = p_country
  WHERE id = target_user_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'update_profile', target_user_id, 'Updated user profile');

  PERFORM public.notify_user(
    target_user_id,
    'account',
    'Profile Updated',
    'Your account profile has been updated by an administrator.'
  );
END;
$function$;

-- 9. Modify admin_set_account_lock to notify user
CREATE OR REPLACE FUNCTION public.admin_set_account_lock(
  p_user_id uuid,
  p_locked boolean,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  UPDATE public.profiles
  SET account_locked = p_locked, account_lock_message = p_message
  WHERE id = p_user_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'set_account_lock', p_user_id,
    CASE WHEN p_locked THEN 'Account locked: ' || COALESCE(p_message, '') ELSE 'Account unlocked' END);

  PERFORM public.notify_user(
    p_user_id,
    CASE WHEN p_locked THEN 'security_alert' ELSE 'success' END,
    CASE WHEN p_locked THEN 'Account Suspended' ELSE 'Account Restored' END,
    CASE WHEN p_locked THEN
      'Your account has been suspended. ' || COALESCE(p_message, 'Please contact support for more information.')
    ELSE
      'Your account has been restored. You can resume trading normally.'
    END
  );
END;
$function$;

-- 10. Modify admin_set_withdrawal_lock to notify user
CREATE OR REPLACE FUNCTION public.admin_set_withdrawal_lock(
  p_user_id uuid,
  p_locked boolean,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  UPDATE public.profiles
  SET withdrawal_locked = p_locked, withdrawal_lock_message = p_message
  WHERE id = p_user_id;

  INSERT INTO public.activity_logs (admin_id, action, target_user_id, details)
  VALUES (v_requester, 'set_withdrawal_lock', p_user_id,
    CASE WHEN p_locked THEN 'Withdrawal locked: ' || COALESCE(p_message, '') ELSE 'Withdrawal unlocked' END);

  PERFORM public.notify_user(
    p_user_id,
    CASE WHEN p_locked THEN 'warning' ELSE 'success' END,
    CASE WHEN p_locked THEN 'Withdrawals Suspended' ELSE 'Withdrawals Restored' END,
    CASE WHEN p_locked THEN
      'Your withdrawal access has been suspended. ' || COALESCE(p_message, 'Please contact support for more information.')
    ELSE
      'Your withdrawal access has been restored. You can request withdrawals normally.'
    END
  );
END;
$function$;

-- 11. Modify admin_send_message to notify user (admin replied to conversation)
CREATE OR REPLACE FUNCTION public.admin_send_message(
  target_user_id uuid,
  p_body text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  INSERT INTO public.messages (user_id, from_admin, sender_id, subject, body, admin_read, user_read)
  VALUES (target_user_id, true, v_requester, 'Admin Reply', p_body, true, false);

  PERFORM public.notify_user(
    target_user_id,
    'account',
    'New Message from Support',
    'You have received a new message from our support team. Check your Messages tab to read it.'
  );
END;
$function$;

-- Enable realtime on notifications table
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
