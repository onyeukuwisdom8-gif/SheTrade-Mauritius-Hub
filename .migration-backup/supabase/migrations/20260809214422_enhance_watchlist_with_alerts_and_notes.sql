/*
# Enhance Watchlist: Price Alerts + Personal Notes

## 1. Modified Tables
- `watchlist_items`: Added `notes` column (text, nullable) for personal annotations per tracked instrument.
- `watchlist_items`: Added `added_price` column (numeric, nullable) to record the price at the time the item was added, enabling "price since added" tracking.

## 2. New Tables
- `price_alerts`: Stores user-defined price alerts for watchlist instruments.
  - `id` (uuid, primary key)
  - `user_id` (uuid, not null, defaults to auth.uid(), references auth.users ON DELETE CASCADE)
  - `symbol` (text, not null) — the instrument symbol to watch
  - `condition` (text, not null) — 'above' or 'below'
  - `target_price` (numeric, not null) — the threshold price
  - `triggered` (boolean, not null, default false) — whether the alert has fired
  - `created_at` (timestamptz, default now())

## 3. Security
- `price_alerts` has RLS enabled with owner-scoped CRUD policies (authenticated only).
- `watchlist_items` existing RLS policies already cover the new columns (UPDATE policy allows modifying any column owned by the user).

## 4. Notes
- The `notes` and `added_price` columns are nullable so existing rows are unaffected.
- Price alerts are checked client-side against the live price feed; when an alert's condition is met, `triggered` is set to true and a toast notification is shown.
*/

-- Add notes column to watchlist_items
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'watchlist_items' AND column_name = 'notes'
  ) THEN
    ALTER TABLE watchlist_items ADD COLUMN notes text;
  END IF;
END $$;

-- Add added_price column to watchlist_items
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'watchlist_items' AND column_name = 'added_price'
  ) THEN
    ALTER TABLE watchlist_items ADD COLUMN added_price numeric;
  END IF;
END $$;

-- Create price_alerts table
CREATE TABLE IF NOT EXISTS price_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  symbol text NOT NULL,
  condition text NOT NULL CHECK (condition IN ('above', 'below')),
  target_price numeric NOT NULL,
  triggered boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE price_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_alerts" ON price_alerts;
CREATE POLICY "select_own_alerts" ON price_alerts FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_alerts" ON price_alerts;
CREATE POLICY "insert_own_alerts" ON price_alerts FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_alerts" ON price_alerts;
CREATE POLICY "update_own_alerts" ON price_alerts FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_alerts" ON price_alerts;
CREATE POLICY "delete_own_alerts" ON price_alerts FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- Index for efficient lookup by user
CREATE INDEX IF NOT EXISTS idx_price_alerts_user_id ON price_alerts(user_id);