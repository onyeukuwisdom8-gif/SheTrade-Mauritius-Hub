---
name: Protected Admin access
description: Nova Trade Admin access is tied to the Clerk identity and requires a recent verified second factor.
---

Nova Trade keeps the landing page and global synthetic market tape public, but all account, financial, notification, user-scoped market-control, and Admin data paths require a Clerk session. The canonical Admin identity is the verified Clerk account with email `shetradepremiumhub@gmail.com`; its application profile is promoted to `SUPER_ADMIN` and `ACTIVE` during identity provisioning. The designated Admin is admitted server-side through that authenticated identity plus the persisted Admin profile; other Admins still require a recent verified second factor for Admin RPCs and tables.

**Why:** Public Admin mode exposed financial data and mutation paths through one shared identity. The private boundary must be enforced server-side even if a client is modified or a stale browser page is opened, while the designated owner account must not be locked out by a session-claim MFA-age mismatch.

**How to apply:** Treat Clerk session identity and the persisted profile role as mandatory checks. The designated email only changes the MFA-age requirement after `isAdmin` is already true; never use the email alone as proof of a live session or Admin role. Other Admins require a recent verified second-factor claim. Anonymous market tickets must remain global-only.