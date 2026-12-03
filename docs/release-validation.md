# Release validation notes

This workspace uses PostgreSQL through `drizzle-orm/node-postgres` and a
`pg.Pool` created from `DATABASE_URL` in `lib/db/src/index.ts`. The Drizzle
configuration uses the PostgreSQL dialect and `dbCredentials.url`; it does not
use the AWS Data API driver or AWS Data API credentials.

## Safe local checks

- `pnpm test` runs the Node test runner through `@workspace/scripts` without
  writing to the database. The tests exercise the production live valuation
  arithmetic (including long/short profit and loss) and malformed-position
  filtering.
- `pnpm test:release` runs the unauthenticated HTTP boundary smoke checks. It defaults
  to a 10-second timeout per request; set `BASE_URL` and optionally
  `SMOKE_TIMEOUT_MS` for another deployment or timeout.
- The Admin UI performs a server-authoritative `/api/nova/admin-preflight`
  before any Admin data fan-out. A failed recent-MFA check renders one clear
  `Administrator MFA required` state and does not start the customer,
  deposits, withdrawals, notifications, or settings requests.
- Approved deposits and withdrawals update the canonical portfolio, wallet,
  wallet transaction, and accounting event in one transaction. Their ledger
  events use the request ID as an idempotency key, so retries cannot credit or
  debit the account twice.
- Repeated Admin authorization of an already-active customer is idempotent:
  it returns success, does not duplicate notifications or authorization
  audit entries, and only provisions a missing canonical wallet or portfolio.
- Database outages return `503 PRODUCTION_DATABASE_UNAVAILABLE` instead of
  exposing raw database failures or generic server errors to clients.
- `pnpm --filter @workspace/db run check` is **not applicable** to the current
  checkout. Drizzle Kit requires a checked-in migration journal at
  `lib/db/drizzle/meta/_journal.json`; without that journal the command fails
  explicitly with `ENOENT` rather than validating the schema. It requires
  `DATABASE_URL` to be present so the config can load, but do not create or
  invent a migration baseline just to make this check pass. This is not
  release evidence for schema correctness or production database availability,
  and it performs no application financial writes.

The database package currently has no checked-in Drizzle migrations; its
existing `push` scripts are development schema operations and are not release
evidence. Do not point production at development data or use `push-force` as a
release check.

## Deliberately not claimed by this suite

The repository still needs isolated database-backed integration tests for
customer approval/provisioning, settlement ledger invariants, and concurrent
approval/open/close/settlement races. The release smoke suite verifies that
unauthenticated dashboard, financial table, and Admin RPC requests return
`401`; the public market stream returns only a global synthetic-market ticket.
The suite does not claim a signed-in Clerk session, real email delivery, recent
MFA completion, or two-user browser isolation.
Production database availability and authenticated browser smoke verification
remain manual release actions. No production database writes are part of these
checks.

ESLint is not currently installed or configured in this workspace. Adding a
parser/plugin stack would change the dependency graph and lint policy across
the generated API/client and artifact packages, so this release pass does not
claim a lint result or add a misleading placeholder command.