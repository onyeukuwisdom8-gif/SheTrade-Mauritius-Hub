-- =====================================================
-- Fix 1: Drop old overloaded functions that still use gen_random_bytes
-- =====================================================

DROP FUNCTION IF EXISTS public.process_deposit(numeric, text, text);
DROP FUNCTION IF EXISTS public.process_transfer(numeric, text);

-- =====================================================
-- Fix 2: Revoke EXECUTE from anon for ALL SECURITY DEFINER functions
-- These functions run with elevated privileges and should never be
-- callable without authentication. The admin functions additionally
-- check is_admin_user() internally, but defense-in-depth means anon
-- should not even be able to invoke them.
-- =====================================================

-- Admin-only functions
REVOKE EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_approve_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_complete_withdrawal(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_crypto_wallet(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_deposit_account(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_holding(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_instrument(text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_delete_notification(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_deny_withdrawal(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_activity_logs(integer, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_all_instruments() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_balance_adjustments(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversation(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_conversations() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_customers() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_trading_settings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_unread_count() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_user_holdings(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_get_wallet_settings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_log_activity(text, uuid, jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_mark_conversation_read(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_reset_portfolio(uuid, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_save_settings(jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_send_message(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_account_lock(uuid, boolean, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_crypto_status(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_deposit_status(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_withdrawal_lock(uuid, boolean, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_toggle_notification_publish(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_profile(uuid, text, text, text, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_trading_settings(boolean, text[], numeric, numeric, numeric, numeric, numeric, numeric, integer, integer, jsonb, jsonb) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_update_wallet_settings(boolean, boolean, boolean, text[], text[], numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_crypto_wallet(uuid, text, text, text, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_deposit_account(uuid, text, text, text, text, text, text, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_holding(uuid, text, text, text, numeric, numeric, numeric, numeric, boolean, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_instrument(text, text, text, numeric, numeric, numeric, boolean, numeric, boolean, integer) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_upsert_notification(uuid, text, text, text, boolean) FROM anon;

-- Admin data retrieval functions (used by admin panel, check is_admin internally)
REVOKE EXECUTE ON FUNCTION public.get_all_users() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_all_positions() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_user_count() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_user_detail(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_user_positions_admin(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.is_admin_user() FROM anon;

-- User-facing functions (require authenticated user)
REVOKE EXECUTE ON FUNCTION public.process_deposit(numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_withdrawal(numeric, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.process_transfer(numeric, text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.ensure_wallet() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_trading_settings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_wallet_settings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_visible_instruments() FROM anon;
REVOKE EXECUTE ON FUNCTION public.get_my_holdings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.user_get_unread_message_count() FROM anon;

-- System trigger functions (never callable directly)
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_welcome_notification() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.protect_is_admin() FROM anon, authenticated;

-- =====================================================
-- Fix 3: Fix trigger_set_updated_at mutable search_path
-- =====================================================

CREATE OR REPLACE FUNCTION public.trigger_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

-- =====================================================
-- Fix 4: Add RLS policy for rate_limits table
-- This table is only used by server-side rate limiting logic,
-- not directly by users. Deny all access from anon and authenticated.
-- =====================================================

CREATE POLICY "rate_limits_no_access" ON public.rate_limits
  FOR ALL TO anon, authenticated
  USING (false)
  WITH CHECK (false);
