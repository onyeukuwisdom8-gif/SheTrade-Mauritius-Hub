/*
# Add admin RPC functions to view any customer's transactions and notifications

## Purpose
Admins need to view a specific customer's full balance transaction history and
notification list from the admin panel. The existing RLS policies on
`wallet_transactions` and `notifications` restrict access to `auth.uid() = user_id`,
which correctly prevents customers from seeing other users' data — but also blocks
admins. These SECURITY DEFINER functions let admins bypass that restriction safely.

## New Functions
1. `admin_get_user_transactions(p_user_id uuid, p_limit int DEFAULT 200)`
   - Returns the customer's wallet_transactions rows, newest first.
   - Admin-only: checks `is_admin = true` on the caller's profile.
2. `admin_get_user_notifications(p_user_id uuid, p_limit int DEFAULT 100)`
   - Returns the customer's notifications rows, newest first.
   - Admin-only: checks `is_admin = true` on the caller's profile.

## Security
- Both functions are SECURITY DEFINER with `search_path = 'public'`.
- Both verify the caller is an admin before returning data.
- EXECUTE is granted to `authenticated` only (revoked from public/anon).

## No other changes
- No table structure changes.
- No RLS / policy changes.
- No data changes.
*/

CREATE OR REPLACE FUNCTION public.admin_get_user_transactions(p_user_id uuid, p_limit int DEFAULT 200)
RETURNS SETOF public.wallet_transactions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  RETURN QUERY
  SELECT * FROM public.wallet_transactions
  WHERE user_id = p_user_id
  ORDER BY created_at DESC
  LIMIT p_limit;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_user_notifications(p_user_id uuid, p_limit int DEFAULT 100)
RETURNS SETOF public.notifications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_requester uuid;
BEGIN
  SELECT id INTO v_requester FROM public.profiles WHERE id = auth.uid() AND is_admin = true;
  IF v_requester IS NULL THEN RAISE EXCEPTION 'Permission denied: admin access required'; END IF;

  RETURN QUERY
  SELECT * FROM public.notifications
  WHERE user_id = p_user_id
  ORDER BY created_at DESC
  LIMIT p_limit;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_get_user_transactions(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_user_transactions(uuid, int) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.admin_get_user_notifications(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_user_notifications(uuid, int) TO authenticated;
