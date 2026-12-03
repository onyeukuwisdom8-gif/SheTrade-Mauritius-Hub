/*
# Wallet System: Trading Balance, Crypto Balances, and Funding History

## Purpose
Extends the existing wallet system (portfolios.cash_balance) to support:
1. A separate **trading balance** on the portfolios table (for funds allocated to active trading).
2. **Crypto balances** — per-user holdings of crypto instruments (BTC, ETH, etc.).
3. **Wallet transactions** — a full funding history of deposits, withdrawals, and transfers between cash and trading balances.

## Changes to Existing Tables
- `portfolios`: adds `trading_balance` column (numeric, defaults to 0). Non-destructive — existing rows get 0.

## New Tables

1. `crypto_balances`
   - `id` uuid PK
   - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
   - `symbol` text NOT NULL — crypto instrument symbol (e.g. 'BTC/USD')
   - `balance` numeric NOT NULL DEFAULT 0 — amount of crypto held
   - `created_at` timestamptz DEFAULT now()
   - `updated_at` timestamptz DEFAULT now()
   - Unique constraint on (user_id, symbol) — one row per crypto per user.

2. `wallet_transactions`
   - `id` uuid PK
   - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
   - `type` text NOT NULL — 'deposit' | 'withdraw' | 'transfer_in' | 'transfer_out'
   - `amount` numeric NOT NULL — the dollar amount (always positive; direction is in `type`)
   - `currency` text NOT NULL DEFAULT 'USD' — 'USD' or a crypto symbol
   - `status` text NOT NULL DEFAULT 'completed' — 'pending' | 'completed' | 'failed'
   - `description` text nullable — optional note
   - `created_at` timestamptz NOT NULL DEFAULT now()

## Security
- RLS enabled on both new tables.
- Four owner-scoped policies (SELECT/INSERT/UPDATE/DELETE) on each, scoped to `authenticated` with `auth.uid() = user_id`.
- `user_id` columns default to `auth.uid()` so inserts that omit it succeed.
- The `portfolios` table already has RLS and owner-scoped policies — no changes needed.

## Important Notes
1. Non-destructive: adds one column with a default, creates two new tables. No data is lost.
2. The `trading_balance` column lets users separate funds they've allocated to trading from their main cash balance.
3. `wallet_transactions` records every funding event so users have a complete history.
4. Indexes on (user_id, created_at) for efficient history queries.
*/

-- ── Add trading_balance to portfolios ──
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'portfolios' AND column_name = 'trading_balance'
  ) THEN
    ALTER TABLE portfolios ADD COLUMN trading_balance numeric NOT NULL DEFAULT 0;
  END IF;
END $$;

-- ── crypto_balances ──
CREATE TABLE IF NOT EXISTS crypto_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  balance numeric NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE crypto_balances ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS crypto_balances_user_symbol ON crypto_balances(user_id, symbol);
CREATE INDEX IF NOT EXISTS crypto_balances_user ON crypto_balances(user_id);

DROP POLICY IF EXISTS "select_own_crypto_balances" ON crypto_balances;
CREATE POLICY "select_own_crypto_balances" ON crypto_balances FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_crypto_balances" ON crypto_balances;
CREATE POLICY "insert_own_crypto_balances" ON crypto_balances FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_crypto_balances" ON crypto_balances;
CREATE POLICY "update_own_crypto_balances" ON crypto_balances FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_crypto_balances" ON crypto_balances;
CREATE POLICY "delete_own_crypto_balances" ON crypto_balances FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ── wallet_transactions ──
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('deposit', 'withdraw', 'transfer_in', 'transfer_out')),
  amount numeric NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'USD',
  status text NOT NULL DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'failed')),
  description text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE wallet_transactions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS wallet_tx_user_created ON wallet_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS wallet_tx_user_type ON wallet_transactions(user_id, type);

DROP POLICY IF EXISTS "select_own_wallet_tx" ON wallet_transactions;
CREATE POLICY "select_own_wallet_tx" ON wallet_transactions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_wallet_tx" ON wallet_transactions;
CREATE POLICY "insert_own_wallet_tx" ON wallet_transactions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_wallet_tx" ON wallet_transactions;
CREATE POLICY "update_own_wallet_tx" ON wallet_transactions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_wallet_tx" ON wallet_transactions;
CREATE POLICY "delete_own_wallet_tx" ON wallet_transactions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);