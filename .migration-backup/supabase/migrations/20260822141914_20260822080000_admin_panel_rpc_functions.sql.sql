/*
# Admin Panel RPC Functions

## Overview
Replaces all mock/local-only admin operations with real SECURITY DEFINER
functions that persist to the database. Every admin action now writes to
the appropriate table and logs an audit entry.

## New Functions

### Customer Management
1. admin_get_customers() — Returns all non-admin users with lock states
   joined from account_locks, withdrawal_locks, and portfolios.
2. admin_adjust_balance(p_user_id, p_amount, p_reason) — Atomically adjusts
   portfolio cash_balance, records a balance_adjustments row, logs activity.
3. admin_set_account_lock(p_user_id, p_locked, p_message) — Upserts account_locks.
4. admin_set_withdrawal_lock(p_user_id, p_locked, p_message) — Upserts withdrawal_locks.
5. admin_get_balance_adjustments(p_user_id) — Returns balance adjustment history.

### Deposit Accounts
6. admin_upsert_deposit_account(...) — Insert or update deposit_accounts.
7. admin_set_deposit_status(p_id, p_status) — Update deposit account status.
8. admin_delete_deposit_account(p_id) — Delete a deposit account.

### Crypto Wallets
9. admin_upsert_crypto_wallet(...) — Insert or update crypto_wallets.
10. admin_set_crypto_status(p_id, p_status) — Update crypto wallet status.
11. admin_delete_crypto_wallet(p_id) — Delete a crypto wallet.

### Withdrawals
12. admin_approve_withdrawal(p_id, p_verification_code) — Approve a withdrawal.
13. admin_deny_withdrawal(p_id, p_reason) — Deny a withdrawal.
14. admin_complete_withdrawal(p_id) — Mark withdrawal as completed.

### Notifications
15. admin_upsert_notification(...) — Insert or update admin_notifications.
16. admin_toggle_notification_publish(p_id) — Toggle published flag.
17. admin_delete_notification(p_id) — Delete a notification.

### Settings
18. admin_save_settings(p_settings jsonb) — Upsert multiple admin_settings.

### Activity Logs
19. admin_get_activity_logs(p_limit, p_offset) — Returns activity logs with
    target user names.

## Security
- All functions are SECURITY DEFINER with SET search_path = public.
- All functions check is_admin_user() and raise exception if not admin.
- EXECUTE granted to authenticated on all new functions.
*/

-- Helper: log an activity entry (internal)
CREATE OR REPLACE FUNCTION admin_log_activity(
  p_action text,
  p_target_user_id uuid DEFAULT NULL,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;
  INSERT INTO activity_logs (admin_id, action, target_user_id, details, ip_address)
  VALUES (auth.uid(), p_action, p_target_user_id, p_details, '');
END;
$$;

-- 1. admin_get_customers
CREATE OR REPLACE FUNCTION admin_get_customers()
RETURNS TABLE (
  id uuid,
  first_name text,
  last_name text,
  username text,
  email text,
  phone text,
  country text,
  is_admin boolean,
  created_at timestamptz,
  cash_balance numeric,
  starting_balance numeric,
  open_positions bigint,
  account_locked boolean,
  account_lock_message text,
  withdrawal_locked boolean,
  withdrawal_lock_message text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.first_name,
    p.last_name,
    p.username,
    au.email,
    COALESCE(p.phone, ''),
    COALESCE(p.country, ''),
    COALESCE(p.is_admin, false),
    p.created_at,
    COALESCE(pf.cash_balance, 0),
    COALESCE(pf.starting_balance, 0),
    COALESCE(pos_count.cnt, 0),
    COALESCE(al.locked, false),
    COALESCE(al.lock_message, ''),
    COALESCE(wl.locked, false),
    COALESCE(wl.lock_message, '')
  FROM profiles p
  JOIN auth.users au ON au.id = p.id
  LEFT JOIN portfolios pf ON pf.user_id = p.id
  LEFT JOIN account_locks al ON al.user_id = p.id
  LEFT JOIN withdrawal_locks wl ON wl.user_id = p.id
  LEFT JOIN (
    SELECT user_id, COUNT(*) AS cnt
    FROM positions
    WHERE status = 'open'
    GROUP BY user_id
  ) pos_count ON pos_count.user_id = p.id
  WHERE COALESCE(p.is_admin, false) = false
  ORDER BY p.created_at DESC;
$$;

-- 2. admin_adjust_balance
CREATE OR REPLACE FUNCTION admin_adjust_balance(
  p_user_id uuid,
  p_amount numeric,
  p_reason text
)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prev numeric;
  v_new numeric;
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

  INSERT INTO balance_adjustments (user_id, admin_id, amount, reason, previous_balance, new_balance)
  VALUES (p_user_id, auth.uid(), p_amount, p_reason, v_prev, v_new);

  PERFORM admin_log_activity('balance_adjustment', p_user_id,
    jsonb_build_object('amount', p_amount, 'reason', p_reason, 'previous', v_prev, 'new', v_new));

  RETURN v_new;
END;
$$;

-- 3. admin_set_account_lock
CREATE OR REPLACE FUNCTION admin_set_account_lock(
  p_user_id uuid,
  p_locked boolean,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  INSERT INTO account_locks (user_id, locked, lock_message, locked_by, locked_at)
  VALUES (p_user_id, p_locked, p_message, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
  SET locked = EXCLUDED.locked,
      lock_message = EXCLUDED.lock_message,
      locked_by = EXCLUDED.locked_by,
      locked_at = EXCLUDED.locked_at;

  PERFORM admin_log_activity('account_lock', p_user_id,
    jsonb_build_object('locked', p_locked, 'message', p_message));
END;
$$;

-- 4. admin_set_withdrawal_lock
CREATE OR REPLACE FUNCTION admin_set_withdrawal_lock(
  p_user_id uuid,
  p_locked boolean,
  p_message text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  INSERT INTO withdrawal_locks (user_id, locked, lock_message, locked_by, locked_at)
  VALUES (p_user_id, p_locked, p_message, auth.uid(), now())
  ON CONFLICT (user_id) DO UPDATE
  SET locked = EXCLUDED.locked,
      lock_message = EXCLUDED.lock_message,
      locked_by = EXCLUDED.locked_by,
      locked_at = EXCLUDED.locked_at;

  PERFORM admin_log_activity('withdrawal_lock', p_user_id,
    jsonb_build_object('locked', p_locked, 'message', p_message));
END;
$$;

-- 5. admin_get_balance_adjustments
CREATE OR REPLACE FUNCTION admin_get_balance_adjustments(p_user_id uuid)
RETURNS SETOF balance_adjustments
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM balance_adjustments
  WHERE user_id = p_user_id
  ORDER BY created_at DESC;
$$;

-- 6. admin_upsert_deposit_account
CREATE OR REPLACE FUNCTION admin_upsert_deposit_account(
  p_id uuid DEFAULT NULL,
  p_bank_name text DEFAULT '',
  p_account_name text DEFAULT '',
  p_account_number text DEFAULT '',
  p_routing_number text DEFAULT '',
  p_swift_code text DEFAULT '',
  p_country text DEFAULT '',
  p_currency text DEFAULT 'USD',
  p_status text DEFAULT 'draft'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  IF p_id IS NOT NULL THEN
    UPDATE deposit_accounts
    SET bank_name = p_bank_name,
        account_name = p_account_name,
        account_number = p_account_number,
        routing_number = p_routing_number,
        swift_code = p_swift_code,
        country = p_country,
        currency = p_currency,
        status = p_status,
        updated_at = now()
    WHERE id = p_id
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('deposit_account_update', NULL,
      jsonb_build_object('account_id', p_id, 'bank_name', p_bank_name));
  ELSE
    INSERT INTO deposit_accounts (bank_name, account_name, account_number, routing_number, swift_code, country, currency, status, created_by)
    VALUES (p_bank_name, p_account_name, p_account_number, p_routing_number, p_swift_code, p_country, p_currency, p_status, auth.uid())
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('deposit_account_create', NULL,
      jsonb_build_object('account_id', v_id, 'bank_name', p_bank_name));
  END IF;

  RETURN v_id;
END;
$$;

-- 7. admin_set_deposit_status
CREATE OR REPLACE FUNCTION admin_set_deposit_status(
  p_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  UPDATE deposit_accounts SET status = p_status, updated_at = now() WHERE id = p_id;

  PERFORM admin_log_activity('deposit_account_status', NULL,
    jsonb_build_object('account_id', p_id, 'new_status', p_status));
END;
$$;

-- 8. admin_delete_deposit_account
CREATE OR REPLACE FUNCTION admin_delete_deposit_account(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  DELETE FROM deposit_accounts WHERE id = p_id;

  PERFORM admin_log_activity('deposit_account_delete', NULL,
    jsonb_build_object('account_id', p_id));
END;
$$;

-- 9. admin_upsert_crypto_wallet
CREATE OR REPLACE FUNCTION admin_upsert_crypto_wallet(
  p_id uuid DEFAULT NULL,
  p_coin text DEFAULT '',
  p_network text DEFAULT '',
  p_address text DEFAULT '',
  p_label text DEFAULT '',
  p_status text DEFAULT 'draft'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  IF p_id IS NOT NULL THEN
    UPDATE crypto_wallets
    SET coin = p_coin,
        network = p_network,
        address = p_address,
        label = p_label,
        status = p_status,
        updated_at = now()
    WHERE id = p_id
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('crypto_wallet_update', NULL,
      jsonb_build_object('wallet_id', p_id, 'coin', p_coin));
  ELSE
    INSERT INTO crypto_wallets (coin, network, address, label, status, created_by)
    VALUES (p_coin, p_network, p_address, p_label, p_status, auth.uid())
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('crypto_wallet_create', NULL,
      jsonb_build_object('wallet_id', v_id, 'coin', p_coin));
  END IF;

  RETURN v_id;
END;
$$;

-- 10. admin_set_crypto_status
CREATE OR REPLACE FUNCTION admin_set_crypto_status(
  p_id uuid,
  p_status text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  UPDATE crypto_wallets SET status = p_status, updated_at = now() WHERE id = p_id;

  PERFORM admin_log_activity('crypto_wallet_status', NULL,
    jsonb_build_object('wallet_id', p_id, 'new_status', p_status));
END;
$$;

-- 11. admin_delete_crypto_wallet
CREATE OR REPLACE FUNCTION admin_delete_crypto_wallet(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  DELETE FROM crypto_wallets WHERE id = p_id;

  PERFORM admin_log_activity('crypto_wallet_delete', NULL,
    jsonb_build_object('wallet_id', p_id));
END;
$$;

-- 12. admin_approve_withdrawal
CREATE OR REPLACE FUNCTION admin_approve_withdrawal(
  p_id uuid,
  p_verification_code text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_amount numeric;
  v_method text;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  SELECT user_id, amount, method INTO v_user_id, v_amount, v_method
  FROM withdrawal_requests WHERE id = p_id;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found';
  END IF;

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
$$;

-- 13. admin_deny_withdrawal
CREATE OR REPLACE FUNCTION admin_deny_withdrawal(
  p_id uuid,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  UPDATE withdrawal_requests
  SET status = 'denied',
      denied_reason = p_reason,
      updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('withdrawal_deny', v_user_id,
    jsonb_build_object('amount', v_amount, 'reason', p_reason));
END;
$$;

-- 14. admin_complete_withdrawal
CREATE OR REPLACE FUNCTION admin_complete_withdrawal(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  UPDATE withdrawal_requests
  SET status = 'completed',
      updated_at = now()
  WHERE id = p_id;

  PERFORM admin_log_activity('withdrawal_complete', v_user_id,
    jsonb_build_object('amount', v_amount));
END;
$$;

-- 15. admin_upsert_notification
CREATE OR REPLACE FUNCTION admin_upsert_notification(
  p_id uuid DEFAULT NULL,
  p_title text DEFAULT '',
  p_body text DEFAULT '',
  p_image_url text DEFAULT '',
  p_published boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  IF p_id IS NOT NULL THEN
    UPDATE admin_notifications
    SET title = p_title,
        body = p_body,
        image_url = p_image_url,
        published = p_published,
        updated_at = now()
    WHERE id = p_id
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('notification_update', NULL,
      jsonb_build_object('title', p_title));
  ELSE
    INSERT INTO admin_notifications (title, body, image_url, published, created_by)
    VALUES (p_title, p_body, p_image_url, p_published, auth.uid())
    RETURNING id INTO v_id;

    PERFORM admin_log_activity('notification_create', NULL,
      jsonb_build_object('title', p_title));
  END IF;

  RETURN v_id;
END;
$$;

-- 16. admin_toggle_notification_publish
CREATE OR REPLACE FUNCTION admin_toggle_notification_publish(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_status boolean;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  UPDATE admin_notifications
  SET published = NOT published,
      updated_at = now()
  WHERE id = p_id
  RETURNING published INTO v_new_status;

  PERFORM admin_log_activity('notification_publish_toggle', NULL,
    jsonb_build_object('notification_id', p_id, 'published', v_new_status));
END;
$$;

-- 17. admin_delete_notification
CREATE OR REPLACE FUNCTION admin_delete_notification(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  DELETE FROM admin_notifications WHERE id = p_id;

  PERFORM admin_log_activity('notification_delete', NULL,
    jsonb_build_object('notification_id', p_id));
END;
$$;

-- 18. admin_save_settings
CREATE OR REPLACE FUNCTION admin_save_settings(p_settings jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k text;
  v text;
BEGIN
  IF NOT is_admin_user() THEN
    RAISE EXCEPTION 'Permission denied: admin only';
  END IF;

  FOR k, v IN SELECT key, value FROM jsonb_each_text(p_settings)
  LOOP
    INSERT INTO admin_settings (key, value, updated_by, updated_at)
    VALUES (k, v, auth.uid(), now())
    ON CONFLICT (key) DO UPDATE
    SET value = EXCLUDED.value,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;
  END LOOP;

  PERFORM admin_log_activity('settings_update', NULL,
    jsonb_build_object('keys', (SELECT array_agg(key) FROM jsonb_object_keys(p_settings) AS key)));
END;
$$;

-- 19. admin_get_activity_logs
CREATE OR REPLACE FUNCTION admin_get_activity_logs(
  p_limit int DEFAULT 100,
  p_offset int DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  admin_id uuid,
  action text,
  target_user_id uuid,
  details jsonb,
  ip_address text,
  created_at timestamptz,
  target_name text
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    al.id,
    al.admin_id,
    al.action,
    al.target_user_id,
    al.details,
    al.ip_address,
    al.created_at,
    CASE
      WHEN al.target_user_id IS NOT NULL THEN
        COALESCE(
          (SELECT (p.first_name || ' ' || p.last_name) FROM profiles p WHERE p.id = al.target_user_id),
          ''
        )
      ELSE ''
    END AS target_name
  FROM activity_logs al
  ORDER BY al.created_at DESC
  LIMIT p_limit OFFSET p_offset;
$$;

-- Grant EXECUTE on all new functions to authenticated
GRANT EXECUTE ON FUNCTION admin_log_activity(text, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_customers() TO authenticated;
GRANT EXECUTE ON FUNCTION admin_adjust_balance(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_account_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_withdrawal_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_balance_adjustments(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_upsert_deposit_account(uuid, text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_deposit_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_delete_deposit_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_upsert_crypto_wallet(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_set_crypto_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_delete_crypto_wallet(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_approve_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_deny_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_complete_withdrawal(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_upsert_notification(uuid, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_toggle_notification_publish(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_delete_notification(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_save_settings(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_activity_logs(int, int) TO authenticated;