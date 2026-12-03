/*
# Auto-admin for designated email

## Purpose
When a user signs up with the email `onyuku.com@gmail.com`, their profile is
automatically flagged with `is_admin = true`. This ensures the designated
operator gets admin access to the Admin Panel without any manual database
intervention.

## Changes
1. Modifies the existing `handle_new_user()` trigger function to set
   `is_admin = true` when the new user's email matches the designated admin
   email.
2. Also updates any existing profile matching that email (in case the user
   already signed up before this migration).

## Security
- The `is_admin` flag is set server-side in a SECURITY DEFINER trigger — users
  cannot set it themselves via the API.
- Only the specific email address receives admin privileges.
- The trigger function remains SECURITY DEFINER with search_path = 'public'.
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
  RETURN NEW;
END;
$function$;

-- If the user already exists, flag them as admin now
UPDATE public.profiles
SET is_admin = true
WHERE id IN (
  SELECT id FROM auth.users WHERE email = 'onyuku.com@gmail.com'
);
