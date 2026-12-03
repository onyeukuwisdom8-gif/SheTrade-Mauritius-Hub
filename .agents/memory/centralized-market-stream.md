---
name: Centralized synthetic market stream
description: Defines the authoritative price source and reconnect behavior shared by all trading surfaces.
---

Every price consumer for a canonical asset must use the same server WebSocket timeline. Database instrument IDs and display symbols must normalize to one key, and a connection may subscribe to many asset keys.

**Why:** Independent frontend random walks made Live Chart, Markets, Trade, Watchlist, tickers, and settlement disagree. Mixing a global admin scope with the signed-in admin's user-scoped stream also displayed alternating prices.

**How to apply:** Publish snapshots and ticks per subscribed canonical asset, preserve the latest authoritative quote during disconnects rather than starting a local random walk, and query admin prices for the exact selected global or user scope. Settlement under an active persisted control uses that same server price.