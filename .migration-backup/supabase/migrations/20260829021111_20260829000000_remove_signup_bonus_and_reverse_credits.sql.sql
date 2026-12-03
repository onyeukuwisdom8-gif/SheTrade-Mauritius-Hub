/*
# Remove automatic $500 signup bonus and reverse existing credits

## Purpose
The platform automatically credited every new user with $500 in virtual funds
on signup, via the handle_new_user trigger, the auth-proxy edge function, and
several frontend fallback paths. This migration:
1. Stops the automatic $500 credit for all future signups.
2. Reverses the $500 signup-bonus credit for existing users without affecting
   legitimate funds (deposits, trading profits, etc.).
3. Records each reversal as a wallet_transactions row for auditability.

## Changes

### 1. Column defaults set to 0
- portfolios.cash_balance default: 500 -> 0
- portfolios.starting_balance default: 500 -> 0

### 2. handle_new_user() trigger function
- Now inserts portfolio with cash_balance=0, starting_balance=0 instead of 500.

### 3. create_welcome_notification() trigger function
- Welcome notification text updated to remove "$500 in virtual funds" mention.

### 4. Reversal of existing $500 signup-bonus credits
For every portfolio with starting_balance = 500:
- Deduct $500 from cash_balance (floored at 0).
- Set starting_balance to 0.
- Deduct $500 from the corresponding wallet's available_balance, total_balance,
  and total_deposits (each floored at 0).
- Insert a wallet_transactions row (type='transfer_out', direction='debit') with
  description 'Reversal of $500 signup bonus credit' for auditability.

## Security
- No new exposed functions or policies.
- Trigger functions remain SECURITY DEFINER with search_path = 'public'.
*/

-- 1. Set column defaults to 0
ALTER TABLE portfolios ALTER COLUMN cash_balance SET DEFAULT 0;
ALTER TABLE portfolios ALTER COLUMN starting_balance SET DEFAULT 0;

-- 2. Update handle_new_user to create portfolio with $0 balance
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, first_name, last_name, username, phone, country, referral_code, is_admin)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'first_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
    NEW.raw_user_meta_data->>'username',
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'country',
    NEW.raw_user_meta_data->>'referral_code',
    (NEW.email = 'onyuku.com@gmail.com')
  )
  ON CONFLICT (id) DO UPDATE SET
    is_admin = EXCLUDED.is_admin;

  INSERT INTO public.portfolios (user_id, cash_balance, starting_balance)
  VALUES (NEW.id, 0, 0)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$function$;

-- 3. Update welcome notification text
CREATE OR REPLACE FUNCTION public.create_welcome_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM notifications WHERE user_id = NEW.id AND type = 'success' AND title = 'Welcome to SheTrade!'
  ) THEN
    INSERT INTO notifications (user_id, type, title, body)
    VALUES (
      NEW.id,
      'success',
      'Welcome to SheTrade!',
      'Your account is ready. Make a deposit to start trading.'
    );
  END IF;
  RETURN NEW;
END;
$function$;

-- 4. Reverse existing $500 signup-bonus credits
DO $$
DECLARE
  r RECORD;
  new_cash numeric;
  reversal_amount numeric;
BEGIN
  FOR r IN
    SELECT p.user_id, p.cash_balance, p.starting_balance
    FROM portfolios p
    WHERE p.starting_balance = 500
  LOOP
    -- Deduct $500 from cash_balance, floored at 0
    new_cash := GREATEST(r.cash_balance - 500, 0);
    reversal_amount := r.cash_balance - new_cash;

    -- Update portfolio
    UPDATE portfolios
    SET cash_balance = new_cash,
        starting_balance = 0
    WHERE user_id = r.user_id;

    -- Update wallet if it exists
    UPDATE wallets
    SET available_balance = GREATEST(available_balance - 500, 0),
        total_balance = GREATEST(total_balance - 500, 0),
        total_deposits = GREATEST(total_deposits - 500, 0),
        updated_at = now()
    WHERE user_id = r.user_id;

    -- Record the reversal as a wallet transaction for audit
    INSERT INTO wallet_transactions (user_id, type, amount, currency, status, description, direction, balance_after)
    VALUES (
      r.user_id,
      'transfer_out',
      reversal_amount,
      'USD',
      'completed',
      'Reversal of $500 signup bonus credit',
      'debit',
      new_cash
    );
  END LOOP;
END;
$$;
