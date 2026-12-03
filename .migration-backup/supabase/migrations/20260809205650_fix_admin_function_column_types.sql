-- Fix get_all_users: COUNT(*) returns bigint, but RETURNS TABLE declares integer.
-- Postgres cannot implicitly cast bigint to integer in a function return type,
-- causing a runtime error that makes the RPC fail.
CREATE OR REPLACE FUNCTION public.get_all_users()
RETURNS TABLE(id uuid, first_name text, last_name text, username text, phone text, country text, referral_code text, is_admin boolean, created_at timestamp with time zone, cash_balance numeric, starting_balance numeric, open_positions integer, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
COALESCE(pos_count.cnt, 0)::integer,
au.email
FROM profiles p
LEFT JOIN portfolios port ON port.user_id = p.id
LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions WHERE status = 'open' GROUP BY user_id) pos_count ON pos_count.user_id = p.id
LEFT JOIN auth.users au ON au.id = p.id
ORDER BY p.created_at DESC;
END;
$function$;

-- Fix get_user_detail: same bigint-to-integer mismatch on open_positions and total_positions.
CREATE OR REPLACE FUNCTION public.get_user_detail(target_user_id uuid)
RETURNS TABLE(id uuid, first_name text, last_name text, username text, phone text, country text, referral_code text, is_admin boolean, created_at timestamp with time zone, email text, cash_balance numeric, starting_balance numeric, open_positions integer, total_positions integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
COALESCE(open_count.cnt, 0)::integer,
COALESCE(total_count.cnt, 0)::integer
FROM profiles p
LEFT JOIN auth.users au ON au.id = p.id
LEFT JOIN portfolios port ON port.user_id = p.id
LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions WHERE status = 'open' GROUP BY user_id) open_count ON open_count.user_id = p.id
LEFT JOIN (SELECT user_id, COUNT(*) as cnt FROM positions GROUP BY user_id) total_count ON total_count.user_id = p.id
WHERE p.id = target_user_id;
END;
$function$;

-- Re-grant EXECUTE to authenticated only (CREATE OR REPLACE drops existing grants)
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM anon;
GRANT EXECUTE ON FUNCTION public.get_all_users() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_user_detail(uuid) TO authenticated;