-- Dedupe portfolios: keep one portfolio row per user, then add the unique index.
-- Keep the row with the highest total_balance (earliest created_at on a tie).
-- Safe: positions and orders link by user_id, not portfolio.id, and no FK references portfolios.
BEGIN;

-- Show the duplicate groups before the fix (for the log).
SELECT user_id, count(*) AS rows,
       string_agg(id || ':' || COALESCE(total_balance::text, 'null'), ', ' ORDER BY created_at) AS portfolios
FROM portfolios
GROUP BY user_id
HAVING count(*) > 1
ORDER BY user_id;

-- Delete the extra rows, keeping the best one per user.
DELETE FROM portfolios p
USING (
  SELECT user_id,
         (array_agg(id ORDER BY total_balance DESC NULLS LAST, created_at ASC))[1] AS keep_id
  FROM portfolios
  GROUP BY user_id
  HAVING count(*) > 1
) d
WHERE p.user_id = d.user_id
  AND p.id <> d.keep_id;

-- Create the unique index the health check expects.
CREATE UNIQUE INDEX IF NOT EXISTS portfolios_user_id_unique ON portfolios(user_id);

-- Verify: should be 0 remaining duplicate groups.
SELECT count(*) AS remaining_duplicate_groups
FROM (SELECT user_id FROM portfolios GROUP BY user_id HAVING count(*) > 1) s;

COMMIT;
