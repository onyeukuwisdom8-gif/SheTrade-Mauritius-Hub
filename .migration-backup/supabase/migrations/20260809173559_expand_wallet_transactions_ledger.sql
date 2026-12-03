/*
# Expand wallet_transactions into a unified transaction ledger

## Purpose
Turns the existing `wallet_transactions` table into a single ledger that records
every financial event for a user: deposits, withdrawals, trades (open and close),
fees, commissions, and transfers between cash and trading balances.

## Changes to Existing Tables
- `wallet_transactions`:
  - Adds `tx_id` column (text, unique) — a human-readable transaction ID like
    `TX-20260809-A1B2C3`, generated client-side for every ledger entry.
  - Adds `reference_id` column (uuid, nullable) — links the transaction to a
    related record (e.g. the `positions.id` for a trade, or the `orders.id` for
    an order).
  - Widens the `type` CHECK constraint to include the new types:
    'deposit', 'withdraw', 'trade_open', 'trade_close', 'fee', 'commission',
    'transfer_in', 'transfer_out'.
  - Adds `direction` column (text, nullable) — 'credit' or 'debit', so the UI
    can show inflows vs outflows without inferring from the type.
  - Adds `balance_after` column (numeric, nullable) — snapshot of the user's
    cash balance immediately after the transaction, for audit trail.

## New Tables
None.

## Security
- No changes to existing RLS policies — the table already has owner-scoped
  SELECT/INSERT/UPDATE/DELETE policies for `authenticated` users.
- The new columns inherit the table's existing RLS protection.

## Important Notes
1. Non-destructive: only adds nullable columns and widens a CHECK constraint.
   Existing rows remain valid (old types are a subset of the new constraint).
2. The `tx_id` column is unique and generated client-side so users get a
   readable reference number for every transaction.
3. The `reference_id` column lets the Transactions tab link a ledger entry
   back to the position or order that caused it.
4. The `balance_after` column gives users a running balance snapshot.
*/

-- ── Add tx_id column ──
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'wallet_transactions' AND column_name = 'tx_id'
  ) THEN
    ALTER TABLE wallet_transactions ADD COLUMN tx_id text;
  END IF;
END $$;

-- ── Add reference_id column ──
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'wallet_transactions' AND column_name = 'reference_id'
  ) THEN
    ALTER TABLE wallet_transactions ADD COLUMN reference_id uuid;
  END IF;
END $$;

-- ── Add direction column ──
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'wallet_transactions' AND column_name = 'direction'
  ) THEN
    ALTER TABLE wallet_transactions ADD COLUMN direction text CHECK (direction IN ('credit', 'debit'));
  END IF;
END $$;

-- ── Add balance_after column ──
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'wallet_transactions' AND column_name = 'balance_after'
  ) THEN
    ALTER TABLE wallet_transactions ADD COLUMN balance_after numeric;
  END IF;
END $$;

-- ── Drop old type constraint and add expanded one ──
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE constraint_name = 'wallet_transactions_type_check'
      AND table_name = 'wallet_transactions'
  ) THEN
    ALTER TABLE wallet_transactions DROP CONSTRAINT wallet_transactions_type_check;
  END IF;
END $$;

ALTER TABLE wallet_transactions
  ADD CONSTRAINT wallet_transactions_type_check
  CHECK (type IN ('deposit', 'withdraw', 'trade_open', 'trade_close', 'fee', 'commission', 'transfer_in', 'transfer_out'));

-- ── Add unique index on tx_id ──
CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_tx_id ON wallet_transactions(tx_id) WHERE tx_id IS NOT NULL;

-- ── Add index on reference_id for lookups ──
CREATE INDEX IF NOT EXISTS wallet_transactions_reference_id ON wallet_transactions(reference_id) WHERE reference_id IS NOT NULL;