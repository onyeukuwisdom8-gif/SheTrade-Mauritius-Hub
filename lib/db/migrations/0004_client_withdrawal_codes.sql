-- CLIENT WITHDRAWAL CODES — database migration 0004
-- One row per user holding the 6 codes the admin sets for withdrawal
-- verification, in order: COT, IMF, TAX, APT, NRT, PIN.
-- All code columns are nullable: the admin may set only some of them.
-- A withdrawal can only pass a step when the admin has set that code.
-- Idempotent: safe to re-run.
-- Apply with:  psql "$DATABASE_URL" -f 0004_client_withdrawal_codes.sql

BEGIN;

CREATE TABLE IF NOT EXISTS client_withdrawal_codes (
  user_id TEXT PRIMARY KEY,
  cot_code TEXT,
  imf_code TEXT,
  tax_code TEXT,
  apt_code TEXT,
  nrt_code TEXT,
  pin_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS cot_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS imf_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS tax_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS apt_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS nrt_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS pin_code TEXT;
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE client_withdrawal_codes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

COMMIT;
