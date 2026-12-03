-- Fix remaining functions that still have ambiguous column references.
-- The PL/pgSQL variable `is_admin` conflicts with `profiles.is_admin`
-- when the function has a RETURNS TABLE or other output column named `is_admin`.
-- Qualify all column references with table aliases.

-- 1. admin_get_trading_settings
CREATE OR REPLACE FUNCTION public.admin_get_trading_settings()
RETURNS trading_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
  row trading_settings%ROWTYPE;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  SELECT * INTO row FROM trading_settings WHERE id = 1;
  RETURN row;
END;
$function$;

-- 2. admin_update_trading_settings
CREATE OR REPLACE FUNCTION public.admin_update_trading_settings(
  p_trading_enabled boolean,
  p_supported_categories text[],
  p_default_fee_bps numeric,
  p_default_commission_bps numeric,
  p_crypto_spread_bps numeric,
  p_other_spread_bps numeric,
  p_min_order_size numeric,
  p_max_order_size numeric,
  p_default_leverage integer,
  p_max_leverage integer,
  p_leverage_per_category jsonb,
  p_margin_per_category jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  UPDATE trading_settings SET
    trading_enabled = p_trading_enabled,
    supported_categories = p_supported_categories,
    default_fee_bps = p_default_fee_bps,
    default_commission_bps = p_default_commission_bps,
    crypto_spread_bps = p_crypto_spread_bps,
    other_spread_bps = p_other_spread_bps,
    min_order_size = p_min_order_size,
    max_order_size = p_max_order_size,
    default_leverage = p_default_leverage,
    max_leverage = p_max_leverage,
    leverage_per_category = p_leverage_per_category,
    margin_per_category = p_margin_per_category,
    updated_at = now()
  WHERE id = 1;
END;
$function$;

-- 3. admin_get_wallet_settings
CREATE OR REPLACE FUNCTION public.admin_get_wallet_settings()
RETURNS wallet_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
  row wallet_settings%ROWTYPE;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  SELECT * INTO row FROM wallet_settings WHERE id = 1;
  RETURN row;
END;
$function$;

-- 4. admin_update_wallet_settings
CREATE OR REPLACE FUNCTION public.admin_update_wallet_settings(
  p_deposits_enabled boolean,
  p_withdrawals_enabled boolean,
  p_transfers_enabled boolean,
  p_supported_fiat_currencies text[],
  p_supported_crypto_currencies text[],
  p_min_deposit numeric,
  p_max_deposit numeric,
  p_min_withdrawal numeric,
  p_max_withdrawal numeric,
  p_min_transfer numeric,
  p_max_transfer numeric,
  p_deposit_fee_bps numeric,
  p_withdrawal_fee_bps numeric,
  p_transfer_fee_bps numeric
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  UPDATE wallet_settings SET
    deposits_enabled = p_deposits_enabled,
    withdrawals_enabled = p_withdrawals_enabled,
    transfers_enabled = p_transfers_enabled,
    supported_fiat_currencies = p_supported_fiat_currencies,
    supported_crypto_currencies = p_supported_crypto_currencies,
    min_deposit = p_min_deposit,
    max_deposit = p_max_deposit,
    min_withdrawal = p_min_withdrawal,
    max_withdrawal = p_max_withdrawal,
    min_transfer = p_min_transfer,
    max_transfer = p_max_transfer,
    deposit_fee_bps = p_deposit_fee_bps,
    withdrawal_fee_bps = p_withdrawal_fee_bps,
    transfer_fee_bps = p_transfer_fee_bps,
    updated_at = now()
  WHERE id = 1;
END;
$function$;

-- 5. admin_get_user_holdings
-- Must DROP first: return type changes from SETOF portfolio_holdings to TABLE(...)
DROP FUNCTION IF EXISTS public.admin_get_user_holdings(uuid);

CREATE OR REPLACE FUNCTION public.admin_get_user_holdings(target_user_id uuid)
RETURNS TABLE(
  id uuid,
  user_id uuid,
  symbol text,
  name text,
  category text,
  quantity numeric,
  entry_price numeric,
  current_price_override numeric,
  pnl_override numeric,
  is_active boolean,
  sort_order integer,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT
    ph.id, ph.user_id, ph.symbol, ph.name, ph.category, ph.quantity,
    ph.entry_price, ph.current_price_override, ph.pnl_override,
    ph.is_active, ph.sort_order, ph.created_at, ph.updated_at
  FROM portfolio_holdings ph
  WHERE ph.user_id = target_user_id
  ORDER BY ph.sort_order, ph.symbol;
END;
$function$;

-- 6. admin_upsert_holding
CREATE OR REPLACE FUNCTION public.admin_upsert_holding(
  p_user_id uuid,
  p_symbol text,
  p_name text,
  p_category text,
  p_quantity numeric,
  p_entry_price numeric,
  p_current_price_override numeric,
  p_pnl_override numeric,
  p_is_active boolean,
  p_sort_order integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
  holding_id uuid;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  INSERT INTO portfolio_holdings (user_id, symbol, name, category, quantity, entry_price, current_price_override, pnl_override, is_active, sort_order)
  VALUES (p_user_id, p_symbol, p_name, p_category, p_quantity, p_entry_price, p_current_price_override, p_pnl_override, p_is_active, p_sort_order)
  ON CONFLICT (user_id, symbol) DO UPDATE SET
    name = EXCLUDED.name,
    category = EXCLUDED.category,
    quantity = EXCLUDED.quantity,
    entry_price = EXCLUDED.entry_price,
    current_price_override = EXCLUDED.current_price_override,
    pnl_override = EXCLUDED.pnl_override,
    is_active = EXCLUDED.is_active,
    sort_order = EXCLUDED.sort_order,
    updated_at = now()
  RETURNING id INTO holding_id;
  RETURN holding_id;
END;
$function$;

-- 7. admin_delete_holding
CREATE OR REPLACE FUNCTION public.admin_delete_holding(p_holding_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  SELECT p.is_admin INTO is_admin FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(is_admin, false) THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  DELETE FROM portfolio_holdings WHERE id = p_holding_id;
END;
$function$;

-- Re-grant EXECUTE to authenticated (DROP on admin_get_user_holdings revoked its grant)
GRANT EXECUTE ON FUNCTION public.admin_get_trading_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_trading_settings(boolean, text[], numeric, numeric, numeric, numeric, numeric, numeric, integer, integer, jsonb, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_wallet_settings() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_wallet_settings(boolean, boolean, boolean, text[], text[], numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_get_user_holdings(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_holding(uuid, text, text, text, numeric, numeric, numeric, numeric, boolean, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_holding(uuid) TO authenticated;
