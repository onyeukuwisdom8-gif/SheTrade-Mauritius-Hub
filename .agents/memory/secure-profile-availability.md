---
name: Secure profile availability
description: The authenticated shell must wait for the server-authoritative profile before deciding account status or Admin access.
---

Do not render the authenticated dashboard from Clerk identity alone. Wait for the canonical API profile, and show a retryable error when it cannot be loaded. Preserve an already-loaded profile during transient refresh failures, but clear it on confirmed authorization failure.

**Why:** Account status, country-derived currency, financial eligibility, and Admin authorization are persisted server state. Rendering with an empty fallback profile can briefly expose the wrong navigation or account state during a database or network failure.

**How to apply:** Keep profile-loading/error state in the auth provider and gate the secure app shell on it. Treat 401/403 responses as authorization loss; treat other refresh failures as transient unless no profile has ever loaded.