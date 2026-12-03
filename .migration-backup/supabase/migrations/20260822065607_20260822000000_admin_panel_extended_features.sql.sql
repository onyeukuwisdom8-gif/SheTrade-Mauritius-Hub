/*
# Admin Panel Extended Features

## Overview
Adds comprehensive admin management capabilities: balance adjustments with audit trail,
account/withdrawal locks, deposit management, crypto wallet management, withdrawal
management with verification codes, admin notifications with image attachments,
admin contact settings, and activity/audit logging.

## New Tables

1. **balance_adjustments** — Records every admin-initiated balance change (add/subtract)
   - id, user_id (target user), admin_id (who made the change), amount (positive=add, negative=subtract),
     reason, previous_balance, new_balance, created_at

2. **account_locks** — Per-user account lock state with admin-defined message
   - id, user_id (unique), locked (bool), lock_message (text shown to customer), locked_by (admin id), locked_at

3. **withdrawal_locks** — Per-user withdrawal lock state (separate from account lock)
   - id, user_id (unique), locked (bool), lock_message, locked_by, locked_at

4. **deposit_accounts** — Bank accounts for deposits with approval workflow
   - id, bank_name, account_name, account_number, routing_number, swift_code, country, currency,
     status (draft/pending/approved/disabled), created_by (admin), created_at, updated_at

5. **crypto_wallets** — Crypto wallet addresses with approval workflow
   - id, coin (BTC/ETH/USDT etc), network, address, label, status (draft/pending/approved/disabled),
     created_by, created_at, updated_at

6. **withdrawal_requests** — Customer withdrawal requests with approve/deny + verification
   - id, user_id, amount, currency, method (bank/crypto), destination_details (jsonb),
     status (pending/approved/denied/completed), verification_code, verified (bool),
     approved_by (admin id), approved_at, denied_reason, created_at, updated_at

7. **admin_notifications** — Admin-published notifications (admin writes, customers read)
   - id, title, body, image_url, published (bool), created_by, created_at, updated_at

8. **admin_settings** — Key-value store for admin config (WhatsApp, Telegram, etc.)
   - id, key (unique), value (text), updated_by, updated_at

9. **activity_logs** — Audit trail of all admin actions
   - id, admin_id, action (string), target_user_id, details (jsonb), ip_address, created_at

## Security
- All tables have RLS enabled
- All tables scoped TO authenticated with ownership checks
- Admin-only tables (deposit_accounts, crypto_wallets, admin_notifications, admin_settings, activity_logs)
  use a SECURITY DEFINER function `is_admin_user()` to check admin status
- balance_adjustments, account_locks, withdrawal_locks are admin-writable, user-readable
- withdrawal_requests are user-writable, admin-readable

## Important Notes
1. The `is_admin_user()` function checks if the current user's profile has is_admin = true
2. All admin-only write operations are protected by the is_admin_user() check
3. Customers can read their own withdrawal_requests, balance_adjustments, lock states, and notifications
4. Admin can read/write all records
*/

-- Helper function to check admin status
CREATE OR REPLACE FUNCTION is_admin_user()
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid() AND is_admin = true
  );
$$;

-- 1. balance_adjustments
CREATE TABLE IF NOT EXISTS balance_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  amount numeric NOT NULL,
  reason text NOT NULL DEFAULT '',
  previous_balance numeric NOT NULL DEFAULT 0,
  new_balance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE balance_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_balance_adjustments" ON balance_adjustments;
CREATE POLICY "select_balance_adjustments"
  ON balance_adjustments FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user());

DROP POLICY IF EXISTS "insert_balance_adjustments" ON balance_adjustments;
CREATE POLICY "insert_balance_adjustments"
  ON balance_adjustments FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

-- 2. account_locks
CREATE TABLE IF NOT EXISTS account_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  locked boolean NOT NULL DEFAULT false,
  lock_message text NOT NULL DEFAULT '',
  locked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  locked_at timestamptz
);

ALTER TABLE account_locks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_account_locks" ON account_locks;
CREATE POLICY "select_account_locks"
  ON account_locks FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user());

DROP POLICY IF EXISTS "insert_account_locks" ON account_locks;
CREATE POLICY "insert_account_locks"
  ON account_locks FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_account_locks" ON account_locks;
CREATE POLICY "update_account_locks"
  ON account_locks FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

-- 3. withdrawal_locks
CREATE TABLE IF NOT EXISTS withdrawal_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  locked boolean NOT NULL DEFAULT false,
  lock_message text NOT NULL DEFAULT '',
  locked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  locked_at timestamptz
);

ALTER TABLE withdrawal_locks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_withdrawal_locks" ON withdrawal_locks;
CREATE POLICY "select_withdrawal_locks"
  ON withdrawal_locks FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user());

DROP POLICY IF EXISTS "insert_withdrawal_locks" ON withdrawal_locks;
CREATE POLICY "insert_withdrawal_locks"
  ON withdrawal_locks FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_withdrawal_locks" ON withdrawal_locks;
CREATE POLICY "update_withdrawal_locks"
  ON withdrawal_locks FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

-- 4. deposit_accounts
CREATE TABLE IF NOT EXISTS deposit_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_name text NOT NULL,
  account_name text NOT NULL,
  account_number text NOT NULL,
  routing_number text DEFAULT '',
  swift_code text DEFAULT '',
  country text DEFAULT '',
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','disabled')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE deposit_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_deposit_accounts" ON deposit_accounts;
CREATE POLICY "select_deposit_accounts"
  ON deposit_accounts FOR SELECT
  TO authenticated
  USING (is_admin_user() OR status = 'approved');

DROP POLICY IF EXISTS "insert_deposit_accounts" ON deposit_accounts;
CREATE POLICY "insert_deposit_accounts"
  ON deposit_accounts FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_deposit_accounts" ON deposit_accounts;
CREATE POLICY "update_deposit_accounts"
  ON deposit_accounts FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "delete_deposit_accounts" ON deposit_accounts;
CREATE POLICY "delete_deposit_accounts"
  ON deposit_accounts FOR DELETE
  TO authenticated
  USING (is_admin_user());

-- 5. crypto_wallets
CREATE TABLE IF NOT EXISTS crypto_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coin text NOT NULL,
  network text NOT NULL,
  address text NOT NULL,
  label text DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','disabled')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crypto_wallets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_crypto_wallets" ON crypto_wallets;
CREATE POLICY "select_crypto_wallets"
  ON crypto_wallets FOR SELECT
  TO authenticated
  USING (is_admin_user() OR status = 'approved');

DROP POLICY IF EXISTS "insert_crypto_wallets" ON crypto_wallets;
CREATE POLICY "insert_crypto_wallets"
  ON crypto_wallets FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_crypto_wallets" ON crypto_wallets;
CREATE POLICY "update_crypto_wallets"
  ON crypto_wallets FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "delete_crypto_wallets" ON crypto_wallets;
CREATE POLICY "delete_crypto_wallets"
  ON crypto_wallets FOR DELETE
  TO authenticated
  USING (is_admin_user());

-- 6. withdrawal_requests
CREATE TABLE IF NOT EXISTS withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  currency text NOT NULL DEFAULT 'USD',
  method text NOT NULL DEFAULT 'bank' CHECK (method IN ('bank','crypto')),
  destination_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied','completed')),
  verification_code text DEFAULT '',
  verified boolean NOT NULL DEFAULT false,
  approved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  denied_reason text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE withdrawal_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_withdrawal_requests" ON withdrawal_requests;
CREATE POLICY "select_withdrawal_requests"
  ON withdrawal_requests FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user());

DROP POLICY IF EXISTS "insert_withdrawal_requests" ON withdrawal_requests;
CREATE POLICY "insert_withdrawal_requests"
  ON withdrawal_requests FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_withdrawal_requests" ON withdrawal_requests;
CREATE POLICY "update_withdrawal_requests"
  ON withdrawal_requests FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id OR is_admin_user())
  WITH CHECK (auth.uid() = user_id OR is_admin_user());

-- 7. admin_notifications
CREATE TABLE IF NOT EXISTS admin_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  image_url text DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_admin_notifications" ON admin_notifications;
CREATE POLICY "select_admin_notifications"
  ON admin_notifications FOR SELECT
  TO authenticated
  USING (is_admin_user() OR published = true);

DROP POLICY IF EXISTS "insert_admin_notifications" ON admin_notifications;
CREATE POLICY "insert_admin_notifications"
  ON admin_notifications FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_admin_notifications" ON admin_notifications;
CREATE POLICY "update_admin_notifications"
  ON admin_notifications FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "delete_admin_notifications" ON admin_notifications;
CREATE POLICY "delete_admin_notifications"
  ON admin_notifications FOR DELETE
  TO authenticated
  USING (is_admin_user());

-- 8. admin_settings
CREATE TABLE IF NOT EXISTS admin_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  value text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE admin_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_admin_settings" ON admin_settings;
CREATE POLICY "select_admin_settings"
  ON admin_settings FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "insert_admin_settings" ON admin_settings;
CREATE POLICY "insert_admin_settings"
  ON admin_settings FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

DROP POLICY IF EXISTS "update_admin_settings" ON admin_settings;
CREATE POLICY "update_admin_settings"
  ON admin_settings FOR UPDATE
  TO authenticated
  USING (is_admin_user())
  WITH CHECK (is_admin_user());

-- 9. activity_logs
CREATE TABLE IF NOT EXISTS activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_activity_logs" ON activity_logs;
CREATE POLICY "select_activity_logs"
  ON activity_logs FOR SELECT
  TO authenticated
  USING (is_admin_user());

DROP POLICY IF EXISTS "insert_activity_logs" ON activity_logs;
CREATE POLICY "insert_activity_logs"
  ON activity_logs FOR INSERT
  TO authenticated
  WITH CHECK (is_admin_user());

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_balance_adjustments_user_id ON balance_adjustments(user_id);
CREATE INDEX IF NOT EXISTS idx_balance_adjustments_created_at ON balance_adjustments(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_account_locks_user_id ON account_locks(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawal_locks_user_id ON withdrawal_locks(user_id);
CREATE INDEX IF NOT EXISTS idx_deposit_accounts_status ON deposit_accounts(status);
CREATE INDEX IF NOT EXISTS idx_crypto_wallets_status ON crypto_wallets(status);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_user_id ON withdrawal_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_status ON withdrawal_requests(status);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_published ON admin_notifications(published);
CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_admin_id ON activity_logs(admin_id);

-- Seed default admin settings
INSERT INTO admin_settings (key, value)
VALUES ('whatsapp_number', '+1 234 567 8900')
ON CONFLICT (key) DO NOTHING;

INSERT INTO admin_settings (key, value)
VALUES ('telegram_username', '@SheTradeSupport')
ON CONFLICT (key) DO NOTHING;

INSERT INTO admin_settings (key, value)
VALUES ('whatsapp_display_name', 'SheTrade Support')
ON CONFLICT (key) DO NOTHING;

INSERT INTO admin_settings (key, value)
VALUES ('telegram_display_name', 'SheTrade Official')
ON CONFLICT (key) DO NOTHING;

-- Grant EXECUTE on is_admin_user to authenticated
GRANT EXECUTE ON FUNCTION is_admin_user() TO authenticated;
