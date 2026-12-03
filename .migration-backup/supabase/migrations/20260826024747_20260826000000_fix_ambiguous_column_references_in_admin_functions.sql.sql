/*
# Fix Ambiguous Column References in Admin Functions

## Problem
17 PL/pgSQL SECURITY DEFINER functions use the pattern:
  SELECT is_admin INTO caller_is_admin FROM profiles WHERE id = auth.uid();

When a function has RETURNS TABLE(... is_admin boolean ...) or RETURNS TABLE(id uuid ...),
the output column names create PL/pgSQL variables that conflict with the unqualified
profiles.is_admin and profiles.id column references. Postgres raises:
  ERROR: column reference "is_admin" is ambiguous (or "id" is ambiguous)

This caused every admin panel data load to fail:
- "Could not load users" (get_all_users)
- "Could not load conversations" (admin_get_conversations)
- "Could not load market instruments" (admin_get_all_instruments)
- And all other admin functions using the same pattern.

## Fix
Qualify ALL column references in the admin-check query with table aliases:
  SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();

## Functions Fixed (17 total)
1. get_all_users
2. get_user_count
3. get_user_detail
4. get_user_positions_admin
5. get_all_positions
6. admin_get_all_instruments
7. admin_get_conversations
8. admin_get_conversation
9. admin_get_unread_count
10. admin_mark_conversation_read
11. admin_send_message
12. admin_update_profile
13. admin_get_portfolio_overrides
14. admin_set_portfolio_overrides
15. admin_upsert_instrument
16. admin_delete_instrument
17. admin_reset_portfolio

## Security
No security changes. All functions remain SECURITY DEFINER with same permissions.
The fix is purely a column-reference qualification to resolve PL/pgSQL variable ambiguity.
*/

-- 1. get_all_users
CREATE OR REPLACE FUNCTION public.get_all_users()
RETURNS TABLE(id uuid, first_name text, last_name text, username text, phone text, country text, referral_code text, is_admin boolean, created_at timestamp with time zone, cash_balance numeric, starting_balance numeric, open_positions integer, email text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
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

-- 2. get_user_count
CREATE OR REPLACE FUNCTION public.get_user_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
cnt integer;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

SELECT COUNT(*) INTO cnt FROM profiles;
RETURN cnt;
END;
$function$;

-- 3. get_user_detail
CREATE OR REPLACE FUNCTION public.get_user_detail(target_user_id uuid)
RETURNS TABLE(id uuid, first_name text, last_name text, username text, phone text, country text, referral_code text, is_admin boolean, created_at timestamp with time zone, email text, cash_balance numeric, starting_balance numeric, open_positions integer, total_positions integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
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

-- 4. get_user_positions_admin
CREATE OR REPLACE FUNCTION public.get_user_positions_admin(target_user_id uuid)
RETURNS TABLE(id uuid, symbol text, side text, size numeric, entry_price numeric, status text, created_at timestamp with time zone, closed_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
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
$function$;

-- 5. get_all_positions
CREATE OR REPLACE FUNCTION public.get_all_positions()
RETURNS TABLE(id uuid, user_id uuid, symbol text, side text, size numeric, entry_price numeric, status text, created_at timestamp with time zone, closed_at timestamp with time zone, username text, first_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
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
$function$;

-- 6. admin_get_all_instruments
CREATE OR REPLACE FUNCTION public.admin_get_all_instruments()
RETURNS TABLE(id uuid, symbol text, name text, category text, base_price numeric, pip_size numeric, volatility numeric, is_visible boolean, admin_price numeric, price_override_active boolean, sort_order integer, created_at timestamp with time zone, updated_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

RETURN QUERY
SELECT mi.id, mi.symbol, mi.name, mi.category, mi.base_price, mi.pip_size, mi.volatility, mi.is_visible, mi.admin_price, mi.price_override_active, mi.sort_order, mi.created_at, mi.updated_at
FROM market_instruments mi
ORDER BY mi.category, mi.sort_order, mi.symbol;
END;
$function$;

-- 7. admin_get_conversations
CREATE OR REPLACE FUNCTION public.admin_get_conversations()
RETURNS TABLE(user_id uuid, username text, first_name text, last_name text, last_body text, last_at timestamp with time zone, unread_count bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

RETURN QUERY
SELECT
p.id,
p.username,
p.first_name,
p.last_name,
lm.last_body,
lm.last_at,
COALESCE(unread.cnt, 0)
FROM profiles p
INNER JOIN (
SELECT DISTINCT ON (user_id)
user_id,
body AS last_body,
created_at AS last_at
FROM messages
WHERE from_admin = false
ORDER BY user_id, created_at DESC
) lm ON lm.user_id = p.id
LEFT JOIN (
SELECT user_id, COUNT(*) AS cnt
FROM messages
WHERE from_admin = false AND admin_read = false
GROUP BY user_id
) unread ON unread.user_id = p.id
ORDER BY lm.last_at DESC;
END;
$function$;

-- 8. admin_get_conversation
CREATE OR REPLACE FUNCTION public.admin_get_conversation(target_user_id uuid)
RETURNS TABLE(id uuid, from_admin boolean, sender_id uuid, subject text, body text, admin_read boolean, user_read boolean, created_at timestamp with time zone)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

RETURN QUERY
SELECT
m.id,
m.from_admin,
m.sender_id,
m.subject,
m.body,
m.admin_read,
m.user_read,
m.created_at
FROM messages m
WHERE m.user_id = target_user_id
ORDER BY m.created_at ASC
LIMIT 200;
END;
$function$;

-- 9. admin_get_unread_count
CREATE OR REPLACE FUNCTION public.admin_get_unread_count()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
cnt integer;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

SELECT COUNT(*) INTO cnt FROM messages WHERE from_admin = false AND admin_read = false;
RETURN cnt;
END;
$function$;

-- 10. admin_mark_conversation_read
CREATE OR REPLACE FUNCTION public.admin_mark_conversation_read(target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

UPDATE messages SET admin_read = true WHERE user_id = target_user_id AND from_admin = false;
END;
$function$;

-- 11. admin_send_message
CREATE OR REPLACE FUNCTION public.admin_send_message(target_user_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
caller_id uuid;
BEGIN
caller_id := auth.uid();
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = caller_id;
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

IF p_body IS NULL OR btrim(p_body) = '' THEN
RAISE EXCEPTION 'Message body cannot be empty';
END IF;

INSERT INTO messages (user_id, from_admin, sender_id, subject, body, admin_read, user_read, read)
VALUES (target_user_id, true, caller_id, 'Admin Reply', p_body, true, false, false);
END;
$function$;

-- 12. admin_update_profile
CREATE OR REPLACE FUNCTION public.admin_update_profile(target_user_id uuid, p_first_name text, p_last_name text, p_username text, p_phone text, p_country text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

UPDATE profiles
SET
first_name = p_first_name,
last_name = p_last_name,
username = p_username,
phone = p_phone,
country = p_country
WHERE id = target_user_id;
END;
$function$;

-- 13. admin_get_portfolio_overrides
CREATE OR REPLACE FUNCTION public.admin_get_portfolio_overrides(target_user_id uuid)
RETURNS TABLE(cash_balance numeric, starting_balance numeric, trading_balance numeric, admin_cash_balance numeric, admin_starting_balance numeric, admin_trading_balance numeric, admin_equity_override numeric, admin_pnl_override numeric, admin_portfolio_value_override numeric, admin_override_active boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

RETURN QUERY
SELECT
p.cash_balance,
p.starting_balance,
p.trading_balance,
p.admin_cash_balance,
p.admin_starting_balance,
p.admin_trading_balance,
p.admin_equity_override,
p.admin_pnl_override,
p.admin_portfolio_value_override,
p.admin_override_active
FROM portfolios p
WHERE p.user_id = target_user_id;
END;
$function$;

-- 14. admin_set_portfolio_overrides
CREATE OR REPLACE FUNCTION public.admin_set_portfolio_overrides(target_user_id uuid, p_cash numeric, p_starting numeric, p_trading numeric, p_equity numeric, p_pnl numeric, p_portfolio_value numeric, p_active boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

UPDATE portfolios
SET
admin_cash_balance = p_cash,
admin_starting_balance = p_starting,
admin_trading_balance = p_trading,
admin_equity_override = p_equity,
admin_pnl_override = p_pnl,
admin_portfolio_value_override = p_portfolio_value,
admin_override_active = p_active
WHERE user_id = target_user_id;

IF NOT FOUND THEN
INSERT INTO portfolios (user_id, cash_balance, starting_balance,
admin_cash_balance, admin_starting_balance, admin_trading_balance,
admin_equity_override, admin_pnl_override, admin_portfolio_value_override,
admin_override_active)
VALUES (target_user_id, COALESCE(p_cash, 500), COALESCE(p_starting, 500),
p_cash, p_starting, p_trading, p_equity, p_pnl, p_portfolio_value, p_active);
END IF;
END;
$function$;

-- 15. admin_upsert_instrument
CREATE OR REPLACE FUNCTION public.admin_upsert_instrument(p_symbol text, p_name text, p_category text, p_base_price numeric, p_pip_size numeric, p_volatility numeric, p_is_visible boolean, p_admin_price numeric, p_price_override_active boolean, p_sort_order integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

INSERT INTO market_instruments (symbol, name, category, base_price, pip_size, volatility,
is_visible, admin_price, price_override_active, sort_order, updated_at)
VALUES (p_symbol, p_name, p_category, p_base_price, p_pip_size, p_volatility,
p_is_visible, p_admin_price, p_price_override_active, p_sort_order, now())
ON CONFLICT (symbol) DO UPDATE SET
name = p_name,
category = p_category,
base_price = p_base_price,
pip_size = p_pip_size,
volatility = p_volatility,
is_visible = p_is_visible,
admin_price = p_admin_price,
price_override_active = p_price_override_active,
sort_order = p_sort_order,
updated_at = now();
END;
$function$;

-- 16. admin_delete_instrument
CREATE OR REPLACE FUNCTION public.admin_delete_instrument(p_symbol text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

DELETE FROM market_instruments WHERE symbol = p_symbol;
END;
$function$;

-- 17. admin_reset_portfolio
CREATE OR REPLACE FUNCTION public.admin_reset_portfolio(target_user_id uuid, new_balance numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
caller_is_admin boolean;
BEGIN
SELECT p.is_admin INTO caller_is_admin FROM profiles p WHERE p.id = auth.uid();
IF caller_is_admin IS NOT TRUE THEN
RAISE EXCEPTION 'Access denied: admin only';
END IF;

UPDATE portfolios SET cash_balance = new_balance WHERE user_id = target_user_id;
IF NOT FOUND THEN
INSERT INTO portfolios (user_id, cash_balance, starting_balance) VALUES (target_user_id, new_balance, new_balance);
END IF;
END;
$function$;

-- Re-grant EXECUTE to authenticated (CREATE OR REPLACE preserves grants, but be safe)
GRANT EXECUTE ON FUNCTION public.get_all_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_all_positions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_all_instruments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_conversation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_unread_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_send_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_instrument(text, text, text, numeric, numeric, numeric, boolean, numeric, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_instrument(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) TO authenticated;
