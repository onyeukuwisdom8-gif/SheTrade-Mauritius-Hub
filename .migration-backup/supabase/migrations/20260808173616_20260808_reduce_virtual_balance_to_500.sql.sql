/*
# Reduce virtual balance to $500

## Purpose
The starting virtual balance was $100,000. Reduce it to $500 to better reflect
a realistic practice account size.

## Changes
1. Update portfolios column defaults from 100000 to 500.
2. Update handle_new_user trigger to insert 500 instead of 100000.
3. Update existing portfolios that still have the old default (100000) to 500,
   but only if no positions have been traded (cash_balance == starting_balance).
*/

ALTER TABLE portfolios ALTER COLUMN cash_balance SET DEFAULT 500;
ALTER TABLE portfolios ALTER COLUMN starting_balance SET DEFAULT 500;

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
  VALUES (NEW.id, 500, 500)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$function$;

-- Reset untraded portfolios from old default to new default
UPDATE portfolios
SET cash_balance = 500, starting_balance = 500
WHERE cash_balance = 100000 AND starting_balance = 100000;
