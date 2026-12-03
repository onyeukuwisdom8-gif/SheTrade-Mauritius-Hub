-- Fix EXECUTE grants on SECURITY DEFINER functions.
-- Admin functions have internal is_admin checks that raise exceptions
-- for non-admin callers, so EXECUTE must be granted to authenticated.
-- Anon stays revoked on all admin functions.
-- Trigger functions (protect_is_admin, create_welcome_notification) are
-- never called via RPC — revoke from both anon and authenticated.
-- user_get_unread_message_count uses auth.uid() for scoping — grant to authenticated.

-- Admin functions: re-grant to authenticated (internal is_admin check enforces access)
GRANT EXECUTE ON FUNCTION admin_get_conversation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION admin_get_unread_count() TO authenticated;
GRANT EXECUTE ON FUNCTION admin_mark_conversation_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_reset_portfolio(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_send_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION admin_update_profile(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION get_all_positions() TO authenticated;
GRANT EXECUTE ON FUNCTION get_all_users() TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_count() TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION get_user_positions_admin(uuid) TO authenticated;

-- Trigger functions: never called via RPC, revoke from everyone
REVOKE EXECUTE ON FUNCTION protect_is_admin() FROM authenticated;
REVOKE EXECUTE ON FUNCTION create_welcome_notification() FROM authenticated;

-- User-facing function: scoped by auth.uid(), grant to authenticated
GRANT EXECUTE ON FUNCTION user_get_unread_message_count() TO authenticated;

-- Fix welcome notification text: $100,000 → $500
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
    'Your account is ready. Start trading with $500 in virtual funds.'
  );
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_welcome_notification() FROM anon, authenticated;
