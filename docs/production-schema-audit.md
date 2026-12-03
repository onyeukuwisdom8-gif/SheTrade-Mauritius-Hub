# Production schema audit

## Scope and evidence

This is a read-only metadata audit. Production was queried with
`executeSql({ target: "replit_database", environment: "production" })`; no
customer rows, balances, secrets, or production writes were accessed. The
evidence queries used `information_schema.tables`, `information_schema.columns`,
`pg_indexes`, `pg_constraint`, and an aggregate duplicate check on
`public.portfolios`.

The Drizzle source of truth is `lib/db/src/schema/index.ts`. The latest
read-only production check confirmed that the settlement relations now exist:

- `public.simulated_operations`
- `public.accounting_events`

It also confirmed that the settlement idempotency indexes exist:

- `accounting_events_idempotency_key_unique`
- `simulated_operations_settlement_key_unique`

This supersedes the earlier finding that those relations were absent. The
remaining production invariant gap is the portfolio uniqueness index and the
duplicate data that prevents it from being added safely.

## Remaining production gap

The source declares `portfolios_user_id_unique`, a unique index on
`public.portfolios (user_id)`. It is still absent in production.

The latest production evidence found:

- six duplicated non-null `user_id` groups;
- multiple portfolio rows within those groups; and
- no safe way to select a canonical financial row without explicit
  reconciliation.

The exact duplicate counts must be re-queried immediately before a migration
review; older counts in this document are not a substitute for that check.

## Data-safety classification and blockers

The portfolio uniqueness index is **not safely additive in the current
production state**. Creating it will fail while duplicate `user_id` values
remain. Reconciliation may require preserving references, choosing a
canonical row, and reviewing or merging balances. It is a data-transforming
operation, not routine additive schema work.

Do not delete the oldest, newest, or largest row automatically. Do not merge
financial records from an aggregate guess. Do not use `push-force` to work
around the conflict. Until explicit reconciliation and approval, the API's
deterministic oldest-then-ID compatibility selection remains the safe
read-path behavior.

The settlement tables and their idempotency indexes are present, but the
portfolio invariant is still a production publish blocker. The application
must not report readiness while this invariant is unresolved.

## Current migration strategy

- Drizzle is configured for PostgreSQL in `lib/db/drizzle.config.ts`, using
  `DATABASE_URL` and `lib/db/src/schema/index.ts`.
- There is no checked-in Drizzle migration ledger. The `push` scripts are
  development schema operations and are not release evidence.
- `.replit` points post-merge setup to `scripts/post-merge.sh`, which runs the
  development database push. This is not a production migration.
- The API production artifact only builds and runs the server; it does not run
  schema DDL during deployment.
- Managed PostgreSQL production schema changes must go through the Replit
  Publish flow. Review the diff, resolve any rename warnings explicitly, and
  never add startup DDL or a deploy-time `db:push` hook.

Recommended path:

1. Produce an explicit duplicate-portfolio reconciliation for review.
2. Apply only approved development schema changes through the existing flow.
3. Re-query production metadata and duplicates.
4. Review the Publish diff and apply the unique index only after the duplicate
   invariant is resolved.

## Readiness semantics

`artifacts/api-server/.replit-artifact/artifact.toml` configures `/api/healthz`
as the production startup health path. `/api/health` is the liveness endpoint
and returns `{ "status": "ok" }` without a database query.

`/api/healthz` checks the critical tables, settlement idempotency indexes,
`portfolios_user_id_unique`, and duplicate portfolio groups. It returns `503`
with the missing-index and duplicate-group details until the invariant is safe
to apply. The server listens before restoring saved market controls, so a
database failure reaches readiness instead of preventing the port from
opening.

The current development readiness result is intentionally non-ready:

```json
{
  "status": "error",
  "missingIndexes": ["portfolios_user_id_unique"],
  "duplicatePortfolioGroups": 4
}
```

That development result is separate from the latest production metadata
finding of six duplicate groups. Both environments require reconciliation
before the unique invariant can be claimed.

## Exact blockers

1. `portfolios_user_id_unique` is absent and cannot be added safely until the
   duplicate portfolio users are explicitly reconciled.
2. `/api/healthz` correctly remains non-ready until the duplicate data is
   reconciled and the unique index is applied through the reviewed Publish
   flow.