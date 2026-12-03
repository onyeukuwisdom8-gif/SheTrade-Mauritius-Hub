import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

const router: IRouter = Router();

const requiredTables = [
  "profiles",
  "portfolios",
  "wallets",
  "orders",
  "positions",
  "wallet_transactions",
  "accounting_events",
  "simulated_operations",
] as const;

const requiredIndexes = [
  "accounting_events_idempotency_key_unique",
  "simulated_operations_settlement_key_unique",
  "portfolios_user_id_unique",
] as const;

router.get("/healthz", async (_req, res) => {
  try {
    const [tablesResult, indexesResult, duplicatePortfoliosResult] = await Promise.all([
      db.execute<{ table_name: string | null }>(sql`
        select required.table_name
        from (values
          ('profiles'),
          ('portfolios'),
          ('wallets'),
          ('orders'),
          ('positions'),
          ('wallet_transactions'),
          ('accounting_events'),
          ('simulated_operations')
        ) as required(table_name)
        left join information_schema.tables existing
          on existing.table_schema = 'public'
          and existing.table_name = required.table_name
        where existing.table_name is null
      `),
      db.execute<{ index_name: string | null }>(sql`
        select required.index_name
        from (values
          ('accounting_events_idempotency_key_unique'),
          ('simulated_operations_settlement_key_unique'),
          ('portfolios_user_id_unique')
        ) as required(index_name)
        left join pg_indexes existing
          on existing.schemaname = 'public'
          and existing.indexname = required.index_name
        where existing.indexname is null
      `),
      db.execute<{ duplicate_groups: string }>(sql`
        select count(*)::text as duplicate_groups
        from (
          select user_id
          from portfolios
          where user_id is not null
          group by user_id
          having count(*) > 1
        ) duplicates
      `),
    ]);
    const missingTables = tablesResult.rows.map((row) => row.table_name).filter(Boolean);
    const missingIndexes = indexesResult.rows.map((row) => row.index_name).filter(Boolean);
    const duplicatePortfolioGroups = Number(duplicatePortfoliosResult.rows[0]?.duplicate_groups ?? 0);
    if (missingTables.length > 0 || missingIndexes.length > 0 || duplicatePortfolioGroups > 0) {
      res.status(503).json({
        status: "error",
        ...(missingTables.length > 0 ? { missingTables } : {}),
        ...(missingIndexes.length > 0 ? { missingIndexes } : {}),
        ...(duplicatePortfolioGroups > 0 ? { duplicatePortfolioGroups } : {}),
      });
      return;
    }
    const data = HealthCheckResponse.parse({ status: "ok" });
    res.json(data);
  } catch (error) {
    res.status(503).json({ status: "error" });
  }
});

router.get("/health", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

export default router;
