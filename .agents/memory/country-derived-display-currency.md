---
name: Country-derived display currency
description: Rules for deriving and applying each customer's account denomination from registration country.
---

The server must derive the customer's primary ISO currency from the selected ISO alpha-2 registration country; never trust a separately submitted client currency. Persist that denomination on both portfolio and wallet records and expose it through the dashboard account response.

**Why:** Country and currency must remain synchronized, and client-submitted values could otherwise create mismatched account displays.

**How to apply:** Use the shared account currency formatter for balances, costs, P&L, deposits, withdrawals, and transactions. Keep instrument quote prices in their native pair notation; changing display denomination does not perform FX conversion.