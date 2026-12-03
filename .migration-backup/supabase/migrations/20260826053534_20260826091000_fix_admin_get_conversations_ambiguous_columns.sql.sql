-- Fix: admin_get_conversations has ambiguous column references.
-- Must DROP first because the return type changed (column names differ).

DROP FUNCTION IF EXISTS public.admin_get_conversations();

CREATE FUNCTION public.admin_get_conversations()
RETURNS TABLE(id uuid, username text, first_name text, last_name text, last_body text, last_at timestamp with time zone, unread_count bigint)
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
  SELECT DISTINCT ON (m.user_id)
  m.user_id,
  m.body AS last_body,
  m.created_at AS last_at
  FROM messages m
  WHERE m.from_admin = false
  ORDER BY m.user_id, m.created_at DESC
) lm ON lm.user_id = p.id
LEFT JOIN (
  SELECT m2.user_id, COUNT(*) AS cnt
  FROM messages m2
  WHERE m2.from_admin = false AND m2.admin_read = false
  GROUP BY m2.user_id
) unread ON unread.user_id = p.id
ORDER BY lm.last_at DESC;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.admin_get_conversations() TO authenticated;
