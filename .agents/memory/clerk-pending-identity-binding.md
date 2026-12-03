---
name: Clerk pending identity binding
description: The signup profile is staged before Clerk verification and must be linked using the authenticated Clerk identity after verification.
---

Keep the Clerk user ID separate from the application profile ID during authentication. A pending signup may have a temporary profile ID, so middleware must provision and bind using the Clerk identity first, then use the canonical profile ID for application ownership.

**Why:** Treating the temporary profile ID as the authenticated identity leaves verified signups unlinked and can create duplicate provisioning records on the next request.

**How to apply:** Preserve both identities in auth helpers, bind only unowned pending profiles, and perform profile/portfolio/wallet provisioning inside a per-user transaction lock.