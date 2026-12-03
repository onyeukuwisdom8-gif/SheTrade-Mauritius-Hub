---
name: Development schema duplicates
description: Development database schema pushes can be blocked by pre-existing duplicate financial records.
---

The development database contains duplicate portfolio records for at least one user, so a full Drizzle push can fail while trying to create the declared portfolios user uniqueness index. Do not resolve this by deleting, merging, or selecting a largest/newest record. Add unrelated development tables with narrowly scoped additive DDL and leave reconciliation for an explicit audit and approval.

**Why:** Financial duplicates can represent conflicting balances and references; an automatic migration choice can destroy evidence or move money incorrectly.

**How to apply:** Audit references first, choose the canonical record deterministically only for read compatibility, and delay uniqueness enforcement until conflicts are reconciled.