---
name: Database-backed market controls
description: Defines how targeted synthetic controls are resolved for authenticated charts and trade outcomes.
---

A market control targeted to one user must be persisted and resolved from the database before the global control. The same effective, unexpired setting governs the user's synthetic chart direction and trade close outcome. Uptrend and Downtrend are strict directives, not probabilistic biases: noise must never reverse their tick direction. Neutral stays bounded, while Real Movement uses an unrestricted simulated random walk. Smart Trend is the intentional exception: each five-tick cycle has three target-facing moves and two pullbacks, then the persisted control becomes Real Movement when the target is reached.

**Why:** In-memory or broadcast synchronization can diverge from persisted admin state, especially across restarts and multiple sessions. A normal authenticated database read gives the chart and accounting one source of truth.

**How to apply:** Canonicalize asset symbols before key lookup, read the authenticated user's row first, fall back to the global row, ignore expired or invalid rows, and never accept a client-supplied target user on user-facing reads. Preserve existing prices and candles when controls change, ramp momentum instead of regenerating history, and keep persisted controls advancing server-side even when no chart client is connected.