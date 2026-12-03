/*
# Trading Dashboard Schema — Portfolio, Positions, Watchlist

## Purpose
Creates the data layer for the SheTrade trading dashboard. Each authenticated
user has their own portfolio (cash balance + P&L), open trading positions, and
a customizable watchlist of currency pairs / crypto instruments.

## New Tables

1. `portfolios`
   - `id` uuid PK
   - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
   - `cash_balance` numeric — available cash for trading
   - `starting_balance` numeric — initial deposit for P&L calc
   - `created_at` timestamptz
   - One row per user (enforced by unique user_id)

2. `positions`
   - `id` uuid PK
   - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
   - `symbol` text — e.g. 'EUR/USD', 'BTC/USD'
   - `side` text — 'long' | 'short'
   - `size` numeric — position size in units
   - `entry_price` numeric — price at which position was opened
   - `status` text — 'open' | 'closed'
   - `created_at` timestamptz
   - `closed_at` timestamptz (nullable)

3. `watchlist_items`
   - `id` uuid PK
   - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
   - `symbol` text — instrument symbol
   - `sort_order` int — display ordering
   - `created_at` timestamptz

## Security
- RLS enabled on all three tables.
- All policies scoped to `authenticated` with ownership check `auth.uid() = user_id`.
- Four policies (SELECT/INSERT/UPDATE/DELETE) per table.
- `user_id` columns default to `auth.uid()` so inserts that omit it succeed.
*/

-- ── portfolios ──
CREATE TABLE IF NOT EXISTS portfolios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  cash_balance numeric NOT NULL DEFAULT 100000,
  starting_balance numeric NOT NULL DEFAULT 100000,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE portfolios ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX IF NOT EXISTS portfolios_one_per_user ON portfolios(user_id);

DROP POLICY IF EXISTS "select_own_portfolio" ON portfolios;
CREATE POLICY "select_own_portfolio" ON portfolios FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_portfolio" ON portfolios;
CREATE POLICY "insert_own_portfolio" ON portfolios FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_portfolio" ON portfolios;
CREATE POLICY "update_own_portfolio" ON portfolios FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_portfolio" ON portfolios;
CREATE POLICY "delete_own_portfolio" ON portfolios FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ── positions ──
CREATE TABLE IF NOT EXISTS positions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  side text NOT NULL CHECK (side IN ('long', 'short')),
  size numeric NOT NULL CHECK (size > 0),
  entry_price numeric NOT NULL CHECK (entry_price > 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz
);

ALTER TABLE positions ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS positions_user_status ON positions(user_id, status);

DROP POLICY IF EXISTS "select_own_positions" ON positions;
CREATE POLICY "select_own_positions" ON positions FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_positions" ON positions;
CREATE POLICY "insert_own_positions" ON positions FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_positions" ON positions;
CREATE POLICY "update_own_positions" ON positions FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_positions" ON positions;
CREATE POLICY "delete_own_positions" ON positions FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ── watchlist_items ──
CREATE TABLE IF NOT EXISTS watchlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE watchlist_items ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS watchlist_user ON watchlist_items(user_id);

DROP POLICY IF EXISTS "select_own_watchlist" ON watchlist_items;
CREATE POLICY "select_own_watchlist" ON watchlist_items FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_watchlist" ON watchlist_items;
CREATE POLICY "insert_own_watchlist" ON watchlist_items FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_watchlist" ON watchlist_items;
CREATE POLICY "update_own_watchlist" ON watchlist_items FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_watchlist" ON watchlist_items;
CREATE POLICY "delete_own_watchlist" ON watchlist_items FOR DELETE
  TO authenticated USING (auth.uid() = user_id);
