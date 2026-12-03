-- Create open_position and close_position SECURITY DEFINER functions
-- to replace client-side balance writes in MarketsTab and PositionsTab.
-- These ensure atomic, server-side balance updates with transaction logging.

-- 1. open_position: inserts a position, deducts cash for longs, logs transaction
CREATE OR REPLACE FUNCTION public.open_position(
  p_symbol text,
  p_side text,
  p_size numeric,
  p_entry_price numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_portfolio portfolios%ROWTYPE;
  v_cost numeric;
  v_new_cash numeric;
  v_position_id uuid;
  v_tx_id text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_size IS NULL OR p_size <= 0 THEN
    RAISE EXCEPTION 'Invalid order size';
  END IF;

  IF p_entry_price IS NULL OR p_entry_price <= 0 THEN
    RAISE EXCEPTION 'Invalid entry price';
  END IF;

  IF p_side NOT IN ('long', 'short') THEN
    RAISE EXCEPTION 'Invalid side';
  END IF;

  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
  IF v_portfolio IS NULL THEN
    RAISE EXCEPTION 'Portfolio not found';
  END IF;

  v_cost := p_entry_price * p_size;

  IF p_side = 'long' AND v_cost > v_portfolio.cash_balance THEN
    RAISE EXCEPTION 'Insufficient funds for this order';
  END IF;

  -- Insert position
  INSERT INTO positions (user_id, symbol, side, size, entry_price, status)
  VALUES (v_user_id, p_symbol, p_side, p_size, p_entry_price, 'open')
  RETURNING id INTO v_position_id;

  -- Deduct cash for longs only
  IF p_side = 'long' THEN
    v_new_cash := v_portfolio.cash_balance - v_cost;
    UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;
  ELSE
    v_new_cash := v_portfolio.cash_balance;
  END IF;

  -- Log transaction
  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, reference_id, balance_after)
  VALUES (
    v_user_id, v_tx_id, 'trade_open', v_cost, 'USD', 'completed',
    'Opened ' || p_side || ' ' || p_size || ' ' || p_symbol || ' @ ' || p_entry_price,
    'debit', v_position_id, v_new_cash
  );

  RETURN jsonb_build_object(
    'success', true,
    'position_id', v_position_id,
    'new_cash', v_new_cash
  );
END;
$function$;

-- 2. close_position: marks position closed, returns cash, logs transaction
CREATE OR REPLACE FUNCTION public.close_position(
  p_position_id uuid,
  p_exit_price numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_position positions%ROWTYPE;
  v_portfolio portfolios%ROWTYPE;
  v_pnl numeric;
  v_returned numeric;
  v_new_cash numeric;
  v_tx_id text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_exit_price IS NULL OR p_exit_price <= 0 THEN
    RAISE EXCEPTION 'Invalid exit price';
  END IF;

  SELECT * INTO v_position FROM positions WHERE id = p_position_id AND user_id = v_user_id AND status = 'open';
  IF v_position IS NULL THEN
    RAISE EXCEPTION 'Position not found or already closed';
  END IF;

  -- Calculate P/L
  IF v_position.side = 'long' THEN
    v_pnl := (p_exit_price - v_position.entry_price) * v_position.size;
    v_returned := v_position.entry_price * v_position.size + v_pnl;
  ELSE
    v_pnl := (v_position.entry_price - p_exit_price) * v_position.size;
    v_returned := v_pnl;
  END IF;

  -- Close position
  UPDATE positions SET status = 'closed', exit_price = p_exit_price, closed_at = now()
  WHERE id = p_position_id;

  -- Update cash balance
  SELECT * INTO v_portfolio FROM portfolios WHERE user_id = v_user_id;
  v_new_cash := v_portfolio.cash_balance + v_returned;
  UPDATE portfolios SET cash_balance = v_new_cash WHERE user_id = v_user_id;

  -- Log transaction
  v_tx_id := 'TX-' || to_char(now(), 'YYYYMMDD') || '-' || UPPER(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  INSERT INTO wallet_transactions (user_id, tx_id, type, amount, currency, status, description, direction, reference_id, balance_after)
  VALUES (
    v_user_id, v_tx_id, 'trade_close', abs(v_returned), 'USD', 'completed',
    'Closed ' || v_position.side || ' ' || v_position.size || ' ' || v_position.symbol || ' @ ' || p_exit_price || ' (P/L: ' || CASE WHEN v_pnl >= 0 THEN '+' ELSE '' END || v_pnl || ')',
    'credit', p_position_id, v_new_cash
  );

  RETURN jsonb_build_object(
    'success', true,
    'pnl', v_pnl,
    'new_cash', v_new_cash
  );
END;
$function$;

GRANT EXECUTE ON FUNCTION public.open_position(text, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_position(uuid, numeric) TO authenticated;
