-- Fix: admin_get_conversation(target_user_id uuid) fails with
-- "Could not find the function public.admin_get_conversation without parameters"
-- when the client serializes an undefined arg to {} (zero params).
-- Add a DEFAULT NULL so PostgREST can resolve the function signature
-- even when called with no arguments, and handle NULL gracefully.

CREATE OR REPLACE FUNCTION public.admin_get_conversation(target_user_id uuid DEFAULT NULL)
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

  IF target_user_id IS NULL THEN
    RETURN;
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

-- Re-grant (CREATE OR REPLACE preserves grants, but be safe)
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_get_conversation(uuid) TO authenticated;

-- Notify PostgREST to refresh its schema cache
NOTIFY pgrst, 'reload schema';