---
name: Simulated accounting engine
description: Rules for system-generated simulated operations and their balance effects.
---

System-generated simulated operations are separate from manual admin corrections. Creation is non-financial; only settlement changes the canonical portfolio and wallet, and settlement emits typed accounting events, compatibility wallet transactions, notifications, and audit records in one transaction. Settlement must be idempotent and locked per operation and user.

**Why:** Simulated account activity needs to remain explainable to customers and must not be mistaken for an administrator adjustment or applied twice under retries.

**How to apply:** Keep lifecycle transitions explicit, retain the simulated source marker in every downstream record, and use allocation plus actual return/loss as separate accounting events when settling.