/*
# User Profiles Table for Authentication

## Purpose
Stores extended user profile data collected during sign-up that Supabase Auth
does not hold by default (first name, last name, username, phone, country,
referral code). Each row links 1:1 to an auth.users entry.

## New Tables
1. `profiles`
   - `id` uuid PK — matches auth.users.id (one-to-one)
   - `first_name` text — user's first name
   - `last_name` text — user's last name
   - `username` text UNIQUE — public display handle
   - `phone` text — phone number with country code
   - `country` text — user's country
   - `referral_code` text — optional referral code (nullable)
   - `created_at` timestamptz

## Security
- RLS enabled on profiles.
- Four policies (SELECT/INSERT/UPDATE/DELETE) scoped to authenticated users
  who own the row (auth.uid() = id).
- A trigger auto-creates a profile row whenever a new auth.users record is
  inserted, pulling first_name/last_name/username/phone/country/referral_code
  from the user's metadata so the client does not need a second insert call.

## Important Notes
1. Email confirmation stays OFF — users can log in immediately after sign-up.
2. The trigger function is SECURITY DEFINER so it can write to profiles during
   the auth.users insert (which runs as the signing-up user, before a session
   exists).
*/

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  username text UNIQUE,
  phone text,
  country text,
  referral_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_profile" ON profiles;
CREATE POLICY "select_own_profile" ON profiles FOR SELECT
  TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "insert_own_profile" ON profiles;
CREATE POLICY "insert_own_profile" ON profiles FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "update_own_profile" ON profiles;
CREATE POLICY "update_own_profile" ON profiles FOR UPDATE
  TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "delete_own_profile" ON profiles;
CREATE POLICY "delete_own_profile" ON profiles FOR DELETE
  TO authenticated USING (auth.uid() = id);

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, first_name, last_name, username, phone, country, referral_code)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'first_name', ''),
    COALESCE(NEW.raw_user_meta_data->>'last_name', ''),
    NEW.raw_user_meta_data->>'username',
    NEW.raw_user_meta_data->>'phone',
    NEW.raw_user_meta_data->>'country',
    NEW.raw_user_meta_data->>'referral_code'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
