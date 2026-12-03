/*
# Fix authentication-blocking trigger issues

## Problems fixed
1. `handle_new_user` trigger already inserts a profile row on user creation.
   The edge function's signup action also tries to INSERT a profile row,
   causing a duplicate key violation that silently breaks signup.

2. `protect_is_admin` trigger calls `auth.uid()` which returns NULL when
   the service role updates profiles (e.g. last_login_at on signin).
   This causes the UPDATE to fail, breaking login.

3. `create_welcome_notification` trigger fires on INSERT to profiles.
   Since handle_new_user already inserts the profile, the edge function's
   duplicate insert would also trigger this a second time.

## Solution
1. Make `protect_is_admin` safe for service-role updates by checking
   `auth.uid()` only when it's not NULL (service role bypasses auth).

2. Fix the edge function to use upsert with ON CONFLICT instead of
   plain INSERT, so it works whether or not the trigger already created
   the profile row.

3. Ensure `create_welcome_notification` is idempotent.
*/

-- Fix protect_is_admin: skip the check when auth.uid() is NULL (service role)
CREATE OR REPLACE FUNCTION protect_is_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_is_admin boolean;
  current_uid uuid;
BEGIN
  -- Only enforce the protection when a real authenticated user is making the change
  current_uid := auth.uid();
  IF current_uid IS NULL THEN
    -- Service role or system operation — allow without restriction
    RETURN NEW;
  END IF;

  IF NEW.is_admin = true AND (OLD.is_admin IS NOT TRUE) THEN
    SELECT is_admin INTO current_is_admin FROM profiles WHERE id = current_uid;
    IF current_is_admin IS NOT TRUE THEN
      NEW.is_admin := OLD.is_admin;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Fix create_welcome_notification: make idempotent (don't create duplicate notifications)
CREATE OR REPLACE FUNCTION create_welcome_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Only create welcome notification if one doesn't already exist for this user
  IF NOT EXISTS (
    SELECT 1 FROM notifications WHERE user_id = NEW.id AND type = 'success' AND title = 'Welcome to SheTrade!'
  ) THEN
    INSERT INTO notifications (user_id, type, title, body)
    VALUES (
      NEW.id,
      'success',
      'Welcome to SheTrade!',
      'Your account is ready. Start trading with $500 in virtual funds.'
    );
  END IF;
  RETURN NEW;
END;
$$;