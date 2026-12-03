/*
# Fix invalid notification types in admin functions

## Problem
Several SECURITY DEFINER admin functions call `notify_user()` with type values
that violate the `notifications` table CHECK constraint, which only allows
`'info'`, `'success'`, `'warning'`, `'error'`. When the notification INSERT
fails, the entire function aborts and rolls back all its work.

Affected functions and their invalid types:
1. `admin_send_message` — used `'account'` → fixed to `'info'`
2. `admin_update_profile` — used `'account'` → fixed to `'info'`
3. `admin_set_account_lock` — used `'security_alert'` when locking → fixed to `'warning'`

`admin_adjust_balance` was already fixed in a prior migration.
`admin_set_withdrawal_lock` already uses valid types (`'warning'` / `'success'`).

## No other changes
- No table structure changes.
- No RLS / policy changes.
- All existing logic in each function is preserved exactly — only the
  notification type argument changes.
*/

CREATE OR REPLACE FUNCTION public.admin_send_message(target_user_id uuid, p_body text)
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
    'info',
    'New Message from Support',
    'You have received a new message from our support team. Check your Messages tab to read it.'
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_update_profile(target_user_id uuid, p_first_name text, p_last_name text, p_username text, p_phone text, p_country text)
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
  VALUES (
    v_requester, 'update_profile', target_user_id,
    jsonb_build_object(
      'first_name', p_first_name,
      'last_name', p_last_name,
      'username', p_username,
      'phone', p_phone,
      'country', p_country
    )
  );

  PERFORM public.notify_user(
    target_user_id,
    'info',
    'Profile Updated',
    'Your account profile has been updated by an administrator.'
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_set_account_lock(p_user_id uuid, p_locked boolean, p_message text)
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
    jsonb_build_object('locked', p_locked, 'message', p_message));

  PERFORM public.notify_user(
    p_user_id,
    CASE WHEN p_locked THEN 'warning' ELSE 'success' END,
    CASE WHEN p_locked THEN 'Account Suspended' ELSE 'Account Restored' END,
    CASE WHEN p_locked THEN
      'Your account has been suspended. ' || COALESCE(p_message, 'Please contact support for more information.')
    ELSE
      'Your account has been restored. You can resume trading normally.'
    END
  );
END;
$function$;
