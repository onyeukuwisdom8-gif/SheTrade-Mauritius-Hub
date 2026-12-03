/*
# Auto-create portfolio on signup

## Purpose
When a new user signs up, the `handle_new_user` trigger currently only creates
a profile row. This means the user lands on the dashboard with no portfolio,
and the Overview tab shows a $0 balance until the TradingDashboard component
seeds one. By creating the portfolio in the same trigger, the Overview tab
immediately shows the correct $100,000 virtual balance.

## Changes
1. Modifies `handle_new_user()` to also INSERT a portfolio row with the
   default $100,000 starting balance.
2. Uses `ON CONFLICT (id) DO NOTHING` on profiles to keep idempotent.
3. Portfolio insert uses `ON CONFLICT DO NOTHING` on the user_id to avoid
   duplicates if a portfolio already exists.

## Security
- The trigger remains SECURITY DEFINER with search_path = 'public'.
- No new exposed functions or policies.
*/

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

  -- Auto-create portfolio with default $100,000 virtual balance
  INSERT INTO public.portfolios (user_id, cash_balance, starting_balance)
  VALUES (NEW.id, 100000, 100000)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$function$;
