/*
# Add exit_price column to positions table

1. Modified Tables
- `positions`: adds `exit_price` column (numeric, nullable) to record the price
  at which a closed position was exited. This enables accurate per-trade realized
  P&L calculation and a performance history chart on the Portfolio page.
- The column is nullable so existing open and historical closed positions are not
  affected. New closes will write the exit price; older closed rows remain null
  and are handled gracefully by the frontend.
2. Security
- No changes to RLS policies. The existing owner-scoped policies on `positions`
  already cover SELECT/INSERT/UPDATE/DELETE for authenticated users.
3. Important Notes
- This is a non-destructive migration: it only adds a column, never removes or
  alters existing data.
*/

ALTER TABLE positions
  ADD COLUMN IF NOT EXISTS exit_price numeric;