---
name: Admin customer identity
description: Prevents admin mutations from targeting a related record UUID instead of the customer.
---

Admin customer and detail payloads that combine profile and portfolio fields must explicitly preserve the profile ID as both the response `id` and user target.

**Why:** Spreading a portfolio row over a profile row replaced the customer ID with the portfolio UUID. Admin adjustments appeared successful but wrote balances and notifications under an orphan identity, so the authenticated customer could never read them.

**How to apply:** After merging related records into an admin-facing customer object, assign the profile ID explicitly. Keep authenticated API reads mapped to the canonical profile identity.