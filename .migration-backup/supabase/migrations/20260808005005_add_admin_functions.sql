/*
# Add admin functions for user management

## Purpose
Creates SECURITY DEFINER functions that allow admin users to read all
profiles, portfolios, and positions for the admin panel. Regular users
cannot access these functions — they check the caller's is_admin flag.

## New Functions
1. `get_all_users()` — Returns all profiles with their portfolio summary.
   Only callable by users where profiles.is_admin = true.
2. `get_all_positions()` — Returns all positions (open and closed) with
   profile info. Only callable by admins.
3. `admin_update_portfolio()` — Allows admin to reset a user's portfolio
   balance. Only callable by admins.

## Security
- All functions are SECURITY DEFINER with search_path = public.
- Each function checks auth.uid() against profiles.is_admin and raises
  an exception if the caller is not an admin.
- REVOKE EXECUTE from public and anon, GRANT only to authenticated.

## Important Notes
1. These functions bypass RLS because they run as SECURITY DEFINER.
2. The is_admin check inside each function is the access control.
*/

CREATE OR REPLACE FUNCTION public.get_all_users()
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
  cash_balance numeric,
  starting_balance numeric,
  open_positions int,
  email text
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
    COALESCE(port.cash_balance, 0),
    COALESCE(port.starting_balance, 0),
    COALESCE(pos_count.cnt, 0),
    au.email
  FROM profiles p
  LEFT JOIN portfolios port ON port.user_id = p.id
  LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions WHERE status = 'open' GROUP BY user_id) pos_count ON pos_count.user_id = p.id
  LEFT JOIN auth.users au ON au.id = p.id
  ORDER BY p.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_all_positions()
RETURNS TABLE (
  id uuid,
  user_id uuid,
  symbol text,
  side text,
  size numeric,
  entry_price numeric,
  status text,
  created_at timestamptz,
  closed_at timestamptz,
  username text,
  first_name text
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
    pos.user_id,
    pos.symbol,
    pos.side,
    pos.size,
    pos.entry_price,
    pos.status,
    pos.created_at,
    pos.closed_at,
    p.username,
    p.first_name
  FROM positions pos
  LEFT JOIN profiles p ON p.id = pos.user_id
  ORDER BY pos.created_at DESC
  LIMIT 200;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reset_portfolio(target_user_id uuid, new_balance numeric)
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

  UPDATE portfolios SET cash_balance = new_balance WHERE user_id = target_user_id;
  IF NOT FOUND THEN
    INSERT INTO portfolios (user_id, cash_balance, starting_balance) VALUES (target_user_id, new_balance, new_balance);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_all_users() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_all_positions() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_all_positions() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_all_positions() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) TO authenticated;
