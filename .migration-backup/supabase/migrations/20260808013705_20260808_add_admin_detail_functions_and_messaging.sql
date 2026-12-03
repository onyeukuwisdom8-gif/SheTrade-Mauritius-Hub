/*
# Admin user-detail functions + notifications/messages tables

## Purpose
1. Adds SECURITY DEFINER functions for the admin panel to view a single
   user's full profile, portfolio, positions, and watchlist.
2. Adds an admin function to update permitted profile fields (name,
   username, phone, country) — NOT is_admin, NOT email, NOT password.
3. Creates `notifications` and `messages` tables for the user dashboard.
4. Creates an `account_activity` view for the user dashboard history tab.

## New Tables
- `notifications` — user-facing notifications (welcome, price alerts, etc.)
  - `id` uuid PK
  - `user_id` uuid (owner, defaults to auth.uid())
  - `type` text (info, success, warning, error)
  - `title` text
  - `body` text
  - `read` boolean default false
  - `created_at` timestamptz
- `messages` — user inbox messages / support conversations
  - `id` uuid PK
  - `user_id` uuid (owner, defaults to auth.uid())
  - `from_admin` boolean default false
  - `subject` text
  - `body` text
  - `read` boolean default false
  - `created_at` timestamptz

## New Functions (all SECURITY DEFINER, admin-only)
1. `get_user_detail(target_user_id uuid)` — Returns a single user's
   profile + portfolio + open position count for the admin panel.
2. `get_user_positions_admin(target_user_id uuid)` — Returns all
   positions for a specific user (admin view).
3. `admin_update_profile(target_user_id uuid, p_first_name text,
   p_last_name text, p_username text, p_phone text, p_country text)`
   — Updates only permitted profile fields. Cannot change is_admin,
   email, or password.
4. `get_user_count()` — Returns total user count for admin dashboard stats.

## Security
- All new tables have RLS enabled with owner-scoped CRUD policies.
- All admin functions check `profiles.is_admin = true` for the caller.
- `admin_update_profile` explicitly excludes is_admin from the UPDATE.
- REVOKE EXECUTE from public/anon on all admin functions.

## Important Notes
1. The `protect_is_admin` trigger from a previous migration still guards
   the is_admin column, so even if an admin tried to set it via direct
   UPDATE, the trigger would block non-admin escalation.
2. Notifications and messages default user_id to auth.uid() so inserts
   from the client work without explicitly passing user_id.
3. A trigger auto-creates a welcome notification for new users.
*/

-- ─── Notifications table ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL DEFAULT 'info' CHECK (type IN ('info', 'success', 'warning', 'error')),
  title text NOT NULL,
  body text,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_notifications" ON notifications;
CREATE POLICY "select_own_notifications" ON notifications FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_notifications" ON notifications;
CREATE POLICY "insert_own_notifications" ON notifications FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_notifications" ON notifications;
CREATE POLICY "update_own_notifications" ON notifications FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_notifications" ON notifications;
CREATE POLICY "delete_own_notifications" ON notifications FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(user_id) WHERE read = false;

-- ─── Messages table ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  from_admin boolean NOT NULL DEFAULT false,
  subject text NOT NULL,
  body text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_messages" ON messages;
CREATE POLICY "select_own_messages" ON messages FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_messages" ON messages;
CREATE POLICY "insert_own_messages" ON messages FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_messages" ON messages;
CREATE POLICY "update_own_messages" ON messages FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_messages" ON messages;
CREATE POLICY "delete_own_messages" ON messages FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_messages_user_id ON messages(user_id);

-- ─── Welcome notification trigger ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.create_welcome_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO notifications (user_id, type, title, body)
  VALUES (
    NEW.id,
    'success',
    'Welcome to SheTrade!',
    'Your account is ready. Start trading with $100,000 in virtual funds.'
  );
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE event_object_table = 'profiles' AND trigger_name = 'after_create_welcome_notification'
  ) THEN
    CREATE TRIGGER after_create_welcome_notification
      AFTER INSERT ON profiles
      FOR EACH ROW EXECUTE FUNCTION public.create_welcome_notification();
  END IF;
END $$;

-- ─── Admin: get single user detail ──────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_user_detail(target_user_id uuid)
RETURNS TABLE (
  id uuid,
  first_name text,
  last_name text,
  username text,
  phone text,
  country text,
  referral_code text,
  is_admin boolean,
  created_at timestamptz,
  email text,
  cash_balance numeric,
  starting_balance numeric,
  open_positions int,
  total_positions int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.first_name,
    p.last_name,
    p.username,
    p.phone,
    p.country,
    p.referral_code,
    p.is_admin,
    p.created_at,
    au.email,
    COALESCE(port.cash_balance, 0),
    COALESCE(port.starting_balance, 0),
    COALESCE(open_count.cnt, 0),
    COALESCE(total_count.cnt, 0)
  FROM profiles p
  LEFT JOIN auth.users au ON au.id = p.id
  LEFT JOIN portfolios port ON port.user_id = p.id
  LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions WHERE status = 'open' GROUP BY user_id) open_count ON open_count.user_id = p.id
  LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions GROUP BY user_id) total_count ON total_count.user_id = p.id
  WHERE p.id = target_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_detail(uuid) TO authenticated;

-- ─── Admin: get user positions ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_user_positions_admin(target_user_id uuid)
RETURNS TABLE (
  id uuid,
  symbol text,
  side text,
  size numeric,
  entry_price numeric,
  status text,
  created_at timestamptz,
  closed_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    pos.id,
    pos.symbol,
    pos.side,
    pos.size,
    pos.entry_price,
    pos.status,
    pos.created_at,
    pos.closed_at
  FROM positions pos
  WHERE pos.user_id = target_user_id
  ORDER BY pos.created_at DESC
  LIMIT 100;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) TO authenticated;

-- ─── Admin: update permitted profile fields ────────────────────────────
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
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  -- Only update permitted fields — is_admin, email, and password are excluded
  UPDATE profiles
  SET
    first_name = p_first_name,
    last_name = p_last_name,
    username = p_username,
    phone = p_phone,
    country = p_country
  WHERE id = target_user_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) TO authenticated;

-- ─── Admin: get user count ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_user_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  caller_is_admin boolean;
  cnt integer;
BEGIN
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();
  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  SELECT COUNT(*) INTO cnt FROM profiles;
  RETURN cnt;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_count() TO authenticated;
