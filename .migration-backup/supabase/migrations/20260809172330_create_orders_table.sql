/*
# Create orders table

1. New Tables
- `orders`: tracks every order placed by a user — market and limit orders alike.
  - `id` uuid PK
  - `user_id` uuid NOT NULL (owner, defaults to auth.uid())
  - `symbol` text NOT NULL — instrument symbol (e.g. 'EUR/USD')
  - `side` text NOT NULL — 'long' | 'short'
  - `order_type` text NOT NULL — 'market' | 'limit'
  - `quantity` numeric NOT NULL — order size in units
  - `price` numeric NOT NULL — price at which the order was placed / limit price
  - `status` text NOT NULL — 'pending' | 'executed' | 'cancelled' | 'rejected'
  - `position_id` uuid nullable — links to the positions table when an order creates a position
  - `rejection_reason` text nullable — reason if the order was rejected
  - `created_at` timestamptz NOT NULL DEFAULT now()
  - `executed_at` timestamptz nullable — when the order was filled or cancelled
2. Security
- RLS enabled on `orders`.
- Four owner-scoped policies (SELECT/INSERT/UPDATE/DELETE) scoped to `authenticated`.
- `user_id` defaults to `auth.uid()` so inserts that omit it succeed.
3. Important Notes
- Non-destructive: only creates a new table, does not modify existing tables.
- Index on (user_id, status) for efficient filtering by status.
*/

CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  side text NOT NULL CHECK (side IN ('long', 'short')),
  order_type text NOT NULL DEFAULT 'market' CHECK (order_type IN ('market', 'limit')),
  quantity numeric NOT NULL CHECK (quantity > 0),
  price numeric NOT NULL CHECK (price > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'cancelled', 'rejected')),
  position_id uuid REFERENCES positions(id) ON DELETE SET NULL,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  executed_at timestamptz
);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS orders_user_status ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS orders_created_at ON orders(created_at DESC);

DROP POLICY IF EXISTS "select_own_orders" ON orders;
CREATE POLICY "select_own_orders" ON orders FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_orders" ON orders;
CREATE POLICY "insert_own_orders" ON orders FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_orders" ON orders;
CREATE POLICY "update_own_orders" ON orders FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_orders" ON orders;
CREATE POLICY "delete_own_orders" ON orders FOR DELETE
  TO authenticated USING (auth.uid() = user_id);