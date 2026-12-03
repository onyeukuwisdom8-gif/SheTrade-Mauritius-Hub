/*
# Email verification codes for registration

## Purpose
Stores 6-digit verification codes generated at registration time so users
must confirm ownership of their email address before reaching the trading
dashboard. Codes expire after 10 minutes and can only be used once.

## New Table
- `email_verification_codes`
  - `id` uuid primary key
  - `user_id` uuid → auth.users(id) ON DELETE CASCADE
  - `code` text NOT NULL (6-digit numeric code)
  - `expires_at` timestamptz NOT NULL (now() + 10 minutes)
  - `used_at` timestamptz nullable (set when verified)
  - `created_at` timestamptz default now()

## Security
- RLS enabled.
- Only the authenticated owner can SELECT their own codes.
- INSERT/UPDATE/DELETE is NOT granted to anon or authenticated — all
  mutations go through the auth-proxy edge function which uses the
  service-role key (server-side only).
- An index on `user_id` supports fast lookups during verification.
*/

CREATE TABLE IF NOT EXISTS email_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE email_verification_codes ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_ev_codes_user_id ON email_verification_codes(user_id);
CREATE INDEX IF NOT EXISTS idx_ev_codes_expires ON email_verification_codes(expires_at);

DROP POLICY IF EXISTS "select_own_verification_codes" ON email_verification_codes;
CREATE POLICY "select_own_verification_codes"
ON email_verification_codes FOR SELECT
TO authenticated
USING (auth.uid() = user_id);
