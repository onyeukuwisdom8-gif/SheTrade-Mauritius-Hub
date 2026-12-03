---
name: Trade margin accounting
description: Defines the balance invariant for opening and closing both long and short positions.
---

Both long and short positions reserve the full calculated margin when opened. Closing releases that exact reserved margin plus signed profit or loss; short P&L uses entry minus exit, while long P&L uses exit minus entry.

**Why:** Allowing shorts without reserving funds or crediting raw short-sale proceeds produces incorrect balances and asymmetric risk. Persisting the reserved amount also keeps close calculations stable.

**How to apply:** Any order-entry or position-close path must use the same reserve-and-release invariant, synchronize cash, available, and total columns in both portfolio and wallet records, and reject insufficient funds before opening.

For synthetic trades under an active database-backed directional control, the server—not the client—derives the effective close price used for P&L and records both requested and effective prices.