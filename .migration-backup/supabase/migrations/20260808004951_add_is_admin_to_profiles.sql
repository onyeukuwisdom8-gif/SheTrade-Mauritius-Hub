/*
# Add is_admin column to profiles table

## Purpose
Adds an `is_admin` boolean column to the `profiles` table to distinguish
admin users from regular users. This flag gates access to the admin panel.

## Changes
- `profiles.is_admin` — boolean, defaults to false.

## Security
- Existing RLS policies remain unchanged.
- A SECURITY DEFINER trigger prevents non-admin users from escalating themselves.

## Important Notes
1. Column defaults to false so all existing profiles remain non-admin.
2. To grant admin access: UPDATE profiles SET is_admin = true WHERE id = '<user-id>';
*/

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_admin boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.protect_is_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_is_admin boolean;
BEGIN
  IF NEW.is_admin = true AND (OLD.is_admin IS NOT TRUE) THEN
    SELECT is_admin INTO current_is_admin FROM profiles WHERE id = auth.uid();
    IF current_is_admin IS NOT TRUE THEN
      NEW.is_admin := OLD.is_admin;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.triggers
    WHERE event_object_table = 'profiles' AND trigger_name = 'before_protect_is_admin'
  ) THEN
    CREATE TRIGGER before_protect_is_admin
      BEFORE UPDATE ON profiles
      FOR EACH ROW EXECUTE FUNCTION public.protect_is_admin();
  END IF;
END $$;
