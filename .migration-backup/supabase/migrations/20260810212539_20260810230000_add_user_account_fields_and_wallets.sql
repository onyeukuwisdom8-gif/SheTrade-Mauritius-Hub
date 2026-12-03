/*
# Add user account fields and wallets table

## Purpose
Enhances the existing `profiles` table with account status, role, and login
tracking columns, and creates a new `wallets` table that stores each user's
financial account summary (balances, deposits, withdrawals, profit).

## Changes to `profiles` table
1. `status` (text, default 'ACTIVE') — account status: ACTIVE, SUSPENDED, BANNED
2. `role` (text, default 'USER') — authorization role: USER, SUPPORT, ADMIN, SUPER_ADMIN
3. `last_login_at` (timestamptz, nullable) — last successful login timestamp
4. `updated_at` (timestamptz, default now()) — row modification timestamp

## New table: `wallets`
- `id` (uuid, primary key)
- `user_id` (uuid, FK → auth.users, NOT NULL, DEFAULT auth.uid())
- `account_number` (text, unique) — human-readable account identifier
- `currency` (text, default 'USD')
- `available_balance` (numeric, default 0)
- `total_balance` (numeric, default 0)
- `pending_balance` (numeric, default 0)
- `total_deposits` (numeric, default 0)
- `total_withdrawals` (numeric, default 0)
- `total_profit` (numeric, default 0)
- `created_at` (timestamptz, default now())
- `updated_at` (timestamptz, default now())

## Security
- RLS enabled on `wallets`.
- Owner-scoped read access: each authenticated user can only read their own wallet.
- Financial columns are not writable by browser clients.
- An index on `user_id` for fast lookups.
- An auto-update trigger for `profiles.updated_at` and `wallets.updated_at`.

## Important notes
1. All existing profile records are preserved — new columns get safe defaults.
2. The `wallets` table starts empty. New wallets are created automatically when
   a user signs up or first opens the dashboard through the `ensure_wallet` function.
3. Financial values remain server/database controlled and cannot be changed by
   a browser client.
*/

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE'
  CHECK (status = ANY (ARRAY['ACTIVE'::text, 'SUSPENDED'::text, 'BANNED'::text]));

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'USER'
  CHECK (role = ANY (ARRAY['USER'::text, 'SUPPORT'::text, 'ADMIN'::text, 'SUPER_ADMIN'::text]));

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  account_number text UNIQUE,
  currency text NOT NULL DEFAULT 'USD',
  available_balance numeric NOT NULL DEFAULT 0,
  total_balance numeric NOT NULL DEFAULT 0,
  pending_balance numeric NOT NULL DEFAULT 0,
  total_deposits numeric NOT NULL DEFAULT 0,
  total_withdrawals numeric NOT NULL DEFAULT 0,
  total_profit numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_wallet" ON wallets;
CREATE POLICY "select_own_wallet" ON wallets FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_wallet" ON wallets;
CREATE POLICY "insert_own_wallet" ON wallets FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_wallet" ON wallets;
CREATE POLICY "update_own_wallet" ON wallets FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_wallet" ON wallets;
CREATE POLICY "delete_own_wallet" ON wallets FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

REVOKE INSERT, UPDATE, DELETE ON wallets FROM anon, authenticated;
GRANT SELECT ON wallets TO authenticated;

REVOKE UPDATE ON profiles FROM anon, authenticated;
GRANT UPDATE (first_name, last_name, username, phone, country) ON profiles TO authenticated;

CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);

CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_profiles_updated_at ON profiles;
CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION trigger_set_updated_at();

DROP TRIGGER IF EXISTS set_wallets_updated_at ON wallets;
CREATE TRIGGER set_wallets_updated_at
  BEFORE UPDATE ON wallets
  FOR EACH ROW
  EXECUTE FUNCTION trigger_set_updated_at();

CREATE OR REPLACE FUNCTION ensure_wallet()
RETURNS wallets
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing_wallet wallets%ROWTYPE;
  new_account_number text;
BEGIN
  SELECT * INTO existing_wallet FROM wallets WHERE user_id = auth.uid();
  IF FOUND THEN
    RETURN existing_wallet;
  END IF;

  new_account_number := 'SH' || UPPER(substr(encode(gen_random_bytes(8), 'hex'), 1, 10));

  INSERT INTO wallets (user_id, account_number, currency)
  VALUES (auth.uid(), new_account_number, 'USD')
  RETURNING * INTO existing_wallet;

  RETURN existing_wallet;
END;
$$;

REVOKE EXECUTE ON FUNCTION ensure_wallet() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ensure_wallet() TO authenticated;