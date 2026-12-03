-- Revoke EXECUTE from PUBLIC (which includes anon) on trigger functions
REVOKE EXECUTE ON FUNCTION public.create_welcome_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.protect_is_admin() FROM PUBLIC;
