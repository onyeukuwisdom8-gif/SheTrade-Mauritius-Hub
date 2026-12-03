-- Lock down SECURITY DEFINER functions: revoke EXECUTE from anon and authenticated
-- so they cannot be called directly via the REST API. Admin functions are only
-- callable via the service-role key (used server-side in edge functions).
-- protect_is_admin() is kept executable by authenticated because it's a helper
-- used in RLS policies (RLS runs as the table owner, so this grant is not a
-- privilege escalation, but we revoke anon to prevent unauthenticated calls).

-- Admin-only functions: revoke from both anon and authenticated
REVOKE EXECUTE ON FUNCTION admin_get_conversation(uuid) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_get_conversations() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_get_unread_count() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_mark_conversation_read(uuid) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_reset_portfolio(uuid, numeric) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_send_message(uuid, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION admin_update_profile(uuid, text, text, text, text, text) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_all_positions() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_all_users() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_user_count() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_user_detail(uuid) FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION get_user_positions_admin(uuid) FROM anon, authenticated;

-- Helper functions used in RLS: revoke from anon only
REVOKE EXECUTE ON FUNCTION protect_is_admin() FROM anon;
REVOKE EXECUTE ON FUNCTION create_welcome_notification() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION user_get_unread_message_count() FROM anon;
