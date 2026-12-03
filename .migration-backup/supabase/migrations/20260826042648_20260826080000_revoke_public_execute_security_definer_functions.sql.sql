-- =====================================================
-- Fix: Revoke EXECUTE from PUBLIC for all SECURITY DEFINER functions
-- The previous migration revoked from `anon` but the privilege was
-- granted to PUBLIC (which includes anon). Must revoke from PUBLIC
-- first, then re-grant to `authenticated` only.
-- =====================================================

-- Admin-only functions: revoke from PUBLIC, keep for authenticated
-- (they all check is_admin_user() internally as defense-in-depth)
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_crypto_wallet(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_deposit_account(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_holding(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_instrument(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_delete_notification(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_activity_logs(integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_all_instruments() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_balance_adjustments(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_customers() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_trading_settings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_unread_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_user_holdings(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_get_wallet_settings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_log_activity(text, uuid, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_save_settings(jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_send_message(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_set_account_lock(uuid, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_set_crypto_status(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_set_deposit_status(uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_set_withdrawal_lock(uuid, boolean, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_toggle_notification_publish(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_update_trading_settings(boolean, text[], numeric, numeric, numeric, numeric, numeric, numeric, integer, integer, jsonb, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_update_wallet_settings(boolean, boolean, boolean, text[], text[], numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_crypto_wallet(uuid, text, text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_deposit_account(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_holding(uuid, text, text, text, numeric, numeric, numeric, numeric, boolean, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_instrument(text, text, text, numeric, numeric, numeric, boolean, numeric, boolean, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_notification(uuid, text, text, text, boolean) FROM PUBLIC;

-- Admin data retrieval functions
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_all_positions() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) FROM PUBLIC;

-- User-facing functions
REVOKE EXECUTE ON FUNCTION public.process_deposit(numeric, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_withdrawal(numeric, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.process_transfer(numeric, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ensure_wallet() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_trading_settings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_wallet_settings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_visible_instruments() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.get_my_holdings() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.user_get_unread_message_count() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_admin_user() FROM PUBLIC;

-- System trigger functions — revoke from everyone
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_welcome_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.protect_is_admin() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.trigger_set_updated_at() FROM PUBLIC;

-- Now re-grant EXECUTE to `authenticated` for functions that signed-in users need

-- Admin functions (all check is_admin_user() internally)
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_crypto_wallet(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_deposit_account(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_holding(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_instrument(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_notification(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_activity_logs(integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_all_instruments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_balance_adjustments(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_conversation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_conversations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_customers() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_trading_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_unread_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_user_holdings(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_wallet_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_log_activity(text, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_save_settings(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_send_message(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_account_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_crypto_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_deposit_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_withdrawal_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_toggle_notification_publish(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_trading_settings(boolean, text[], numeric, numeric, numeric, numeric, numeric, numeric, integer, integer, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_wallet_settings(boolean, boolean, boolean, text[], text[], numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_crypto_wallet(uuid, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_deposit_account(uuid, text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_holding(uuid, text, text, text, numeric, numeric, numeric, numeric, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_instrument(text, text, text, numeric, numeric, numeric, boolean, numeric, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_notification(uuid, text, text, text, boolean) TO authenticated;

-- Admin data retrieval functions
GRANT EXECUTE ON FUNCTION public.get_all_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_all_positions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_detail(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) TO authenticated;

-- User-facing functions
GRANT EXECUTE ON FUNCTION public.process_deposit(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_withdrawal(numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.process_transfer(numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_wallet() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trading_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_wallet_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_visible_instruments() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_holdings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.user_get_unread_message_count() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_user() TO authenticated;
