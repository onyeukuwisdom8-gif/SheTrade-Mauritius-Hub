---
name: Portfolio provisioning compatibility
description: Captures the deployment constraint mismatch that affects newly registered account portfolio creation.
---

Portfolio provisioning must not depend on `ON CONFLICT (user_id)` unless the deployed database is verified to have the matching unique constraint. Serialize each user's portfolio/wallet check-and-create operation with a database transaction and advisory lock. If legacy duplicates exist, every reader and writer must consistently use the oldest portfolio as the canonical row.

**Why:** The deployed database can lag behind the Drizzle schema declaration. A missing `user_id` unique constraint can both reject conflict-target inserts and allow concurrent first-login requests to create multiple portfolios, causing admin and customer views to read different balances.

**How to apply:** Provision missing account rows inside the same per-user serialized transaction, order duplicate-compatible portfolio lookups by creation time, and treat schema indexes as deployment prerequisites rather than assuming declarations were already applied.