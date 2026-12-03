---
name: Clerk registration lifecycle
description: How Clerk email verification and application profile activation stay synchronized.
---

Create the Clerk sign-up attempt, await the email-code dispatch, and persist a normalized-email application profile in `PENDING` state before reporting that registration succeeded. Only a verified Clerk session may link that profile to a Clerk user ID and move it to application `UNDER_REVIEW`; only an authorized admin transition may move it to `ACTIVE`.

**Why:** Authentication and application authorization are separate concerns. Email-code verification proves the Clerk identity, but a newly verified non-admin must not receive an operational wallet or portfolio or transact until the platform reviews the application.

**How to apply:** Keep passwords and OTP delivery exclusively in Replit-managed Clerk. Normalize application-controlled emails with `trim().toLowerCase()`, including case-insensitive matching of legacy rows. Send the Clerk code before local-profile recovery so an orphaned row cannot block delivery, then link the pending profile during authenticated provisioning. Provision the canonical wallet and portfolio only inside the locked admin authorization transition; active-only mutations must reject `UNDER_REVIEW`. Application routing must preserve Clerk's nested sign-in/sign-up verification and callback paths instead of matching only the exact entry URL.

The authenticated dashboard may be the first destination after verification, but `UNDER_REVIEW` is a read-restricted application state: the server must reject financial reads and operations, while the UI gives the user a clear review state and only exposes profile, messages, and notifications. Clerk's default sign-up fields do not replace application registration details; a verified user without a country must complete an app-owned profile step before entering the dashboard.

**Why:** A verified Clerk session is not the same as application authorization. Treating the dashboard as active before the admin transition would expose financial data or create a confusing blank-account experience.

**How to apply:** Keep the review status check server-side and derive the dashboard's restricted navigation from the persisted profile status. Do not rely on hidden buttons or client-only checks. Send country as its canonical ISO-2 code through the server preference endpoint so the persisted account currency is recalculated together with profile edits.

For custom password login, create the Clerk sign-in with the identifier first, then explicitly attempt the password first factor. Treat `needs_client_trust` like `needs_second_factor`: select, prepare, and attempt a supported second factor before activating the returned session. Do not interpret every incomplete sign-in status as an email-verification state; that can display a verification page without ever requesting an OTP.

Replit-managed Clerk intentionally uses development keys in the Workspace preview and automatically switches a published custom domain to the isolated Production Clerk instance. Verify the published environment type before classifying the preview's development-key warning as a release blocker.

**Why:** A production audit initially treated the expected Workspace warning as evidence that the published app also used development credentials, but the published Clerk environment reported itself as `production`.

**How to apply:** Do not manually replace Replit-managed Clerk secrets. Check management status and the published domain's Clerk environment metadata without printing key values.

Clerk session `fva` ages are measured in minutes, not seconds. A recent-second-factor policy must interpret the second entry accordingly and fail closed for missing or negative ages.

**Why:** Treating the ages as seconds would accidentally allow a five-minute policy to accept up to five hours of stale verification.

**How to apply:** Keep the server policy and Clerk UI reverification threshold consistent; programmatic test login is not evidence of real email delivery or live MFA.