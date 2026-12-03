-- A dedicated admin-controlled value for only the large TOTAL BALANCE card.
ALTER TABLE public.portfolios
  ADD COLUMN IF NOT EXISTS admin_total_balance_override numeric;

DROP FUNCTION IF EXISTS public.admin_set_portfolio_overrides(
  uuid, numeric, numeric, numeric, numeric, numeric, numeric, boolean
);

CREATE OR REPLACE FUNCTION public.admin_set_portfolio_overrides(
  target_user_id uuid,
  p_total_balance numeric,
  p_cash numeric,
  p_starting numeric,
  p_trading numeric,
  p_equity numeric,
  p_pnl numeric,
  p_portfolio_value numeric,
  p_active boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin
  FROM profiles
  WHERE id = auth.uid();

  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  UPDATE portfolios
  SET
    admin_total_balance_override = p_total_balance,
    admin_cash_balance = p_cash,
    admin_starting_balance = p_starting,
    admin_trading_balance = p_trading,
    admin_equity_override = p_equity,
    admin_pnl_override = p_pnl,
    admin_portfolio_value_override = p_portfolio_value,
    admin_override_active = p_active
  WHERE user_id = target_user_id;

  IF NOT FOUND THEN
    INSERT INTO portfolios (
      user_id,
      cash_balance,
      starting_balance,
      admin_total_balance_override,
      admin_cash_balance,
      admin_starting_balance,
      admin_trading_balance,
      admin_equity_override,
      admin_pnl_override,
      admin_portfolio_value_override,
      admin_override_active
    )
    VALUES (
      target_user_id,
      COALESCE(p_cash, 500),
      COALESCE(p_starting, 500),
      p_total_balance,
      p_cash,
      p_starting,
      p_trading,
      p_equity,
      p_pnl,
      p_portfolio_value,
      p_active
    );
  END IF;
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_get_portfolio_overrides(uuid);

CREATE OR REPLACE FUNCTION public.admin_get_portfolio_overrides(target_user_id uuid)
RETURNS TABLE(
  cash_balance numeric,
  starting_balance numeric,
  trading_balance numeric,
  admin_total_balance_override numeric,
  admin_cash_balance numeric,
  admin_starting_balance numeric,
  admin_trading_balance numeric,
  admin_equity_override numeric,
  admin_pnl_override numeric,
  admin_portfolio_value_override numeric,
  admin_override_active boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  caller_is_admin boolean;
BEGIN
  SELECT is_admin INTO caller_is_admin
  FROM profiles
  WHERE id = auth.uid();

  IF caller_is_admin IS NOT TRUE THEN
    RAISE EXCEPTION 'Access denied: admin only';
  END IF;

  RETURN QUERY
  SELECT
    p.cash_balance,
    p.starting_balance,
    p.trading_balance,
    p.admin_total_balance_override,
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

REVOKE ALL ON FUNCTION public.admin_set_portfolio_overrides(
  uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_get_portfolio_overrides(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_portfolio_overrides(
  uuid, numeric, numeric, numeric, numeric, numeric, numeric, numeric, boolean
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_portfolio_overrides(uuid) TO authenticated;