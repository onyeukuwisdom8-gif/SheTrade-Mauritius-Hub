# SheTrade Premium Hub

SheTrade Premium Hub is a trading platform website with a user dashboard,
Mamba Robot packages, deposits and withdrawals, and a Company Panel for
the admin inside the dashboard.

Live site: https://shetradepremiumhub.site

## What is inside this code

- `artifacts/nova-trade/` — the website people see (frontend).
  Pages include home, markets, platforms, accounts, resources, about,
  sign-in, sign-up, and dashboard.
- `artifacts/api-server/` — the backend server.
  It handles users, balances, deposits, trades, Mamba, notifications,
  wallet, and withdrawal Client Codes.
- `lib/` — shared code used by the website and backend.
- `functions/api/` — Cloudflare Pages proxy that connects the website
  to the backend.
- `lib/db/migrations/` — database setup files, including the
  50 Mamba Robot packages.

## Main parts

- Sign-in: Clerk
- Mamba Robot v2: 50 packages
- Withdrawal Client Codes, in order: COT, IMF, TAX, APT, NRT, PIN.
  The admin sets these codes for each user in the Company Panel,
  Client Codes tab.
- Company Panel: a tab inside `/dashboard` for admin users only.
  There is no separate admin website address.

## Hosting

- Website: Cloudflare Pages
- Backend: Railway
- Database: Postgres

Railway does not auto-deploy on GitHub push for this project.
After pushing new backend code, trigger "Deploy Latest Commit"
by hand in Railway, then check the live site.

## Secret keys — important

Never put secret keys, passwords, or database passwords in this code
or in GitHub.

The live hosting settings hold the secret values, including the
database connection (`DATABASE_URL`) and the Clerk and price-feed
settings. To copy this project to a new place, copy the code from
GitHub, then enter the secret values again in the new hosting
settings yourself. Do not send secret values in chat.

## Copying this project to a new place

1. Copy this code from GitHub.
2. Create a new Postgres database and run the database migrations
   in `lib/db/migrations/`.
3. Deploy the backend (`artifacts/api-server/`) and enter its
   secret settings in the hosting dashboard.
4. Deploy the website (`artifacts/nova-trade/`) and connect it
   to the backend and to Clerk sign-in.
5. Test sign-in, dashboard, Mamba packages, deposits, withdrawals,
   and the Company Panel before telling users.
