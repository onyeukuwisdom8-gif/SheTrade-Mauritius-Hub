---
name: Dashboard total balance
description: Defines which persisted balance the dashboard card displays and how admin adjustments keep account balances aligned.
---

The dashboard Total Balance card must read the dedicated total balance column directly. Admin account adjustments must update total, cash, and available balances together unless a future product requirement explicitly separates them.

**Why:** The dedicated total balance was introduced for admin-set account totals, but the dashboard API continued deriving that field from cash balance and could display $0.00 instead of the admin-entered value.

**How to apply:** Return the stored total balance through the dashboard API and bind the Total Balance card to it. Keep cash and available balance for their own UI metrics and as compatibility fallbacks only.

All account-facing balance reads and financial mutations must select the oldest canonical portfolio and wallet deterministically (`created_at`, then `id`) until duplicate financial rows are reconciled. Derived totals must not be used as an additional trade-authorization gate when settled cash and available cash are sufficient.

**Why:** Duplicate rows existed in live data, and arbitrary `maybeSingle()` reads could disagree with the server's canonical settlement row. A stale derived total could also reject a legitimate order.

**How to apply:** Centralize canonical selection at the API boundary and make client compatibility reads use the same deterministic ordering. Reconcile duplicates before adding the user-level uniqueness constraint.