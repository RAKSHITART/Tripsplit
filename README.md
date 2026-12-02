# TripSplit

**Plan a trip together. Keep shared expenses clear and split them fairly.**

TripSplit helps a group organize trip expenses, see who owes whom, and record payments. Shared expenses can be split in different ways, while private expenses are visible only to the person who added them.
## 🚀 Live Demo

[![Live Demo](https://img.shields.io/badge/Live-Demo-brightgreen?style=for-the-badge&logo=vercel)](https://tripsplit-pi-lake.vercel.app/)

🔗 **Live Application:** https://tripsplit-pi-lake.vercel.app/
## What you can do

- Create trips and invite friends to join.
- Ask an admin to approve new members.
- Add shared expenses and split them equally, by exact amount, by percentage, or by weight.
- Add private expenses that other trip members cannot see.
- View balances and suggested payments between trip members.
- Record payments and let the other person confirm them.
- Save receipts and export expense information as CSV.

Payments are recorded by people in the app; TripSplit does not verify bank transfers.

## What you need

- [Node.js](https://nodejs.org/) 20 or later
- A [Supabase](https://supabase.com/) account and project
- A [Vercel](https://vercel.com/) account to deploy the app

## Run TripSplit on your computer

### 1. Set up the database

In your Supabase project, open **SQL Editor** and run the seven migration files from `supabase/migrations/`, in order:

1. `0001_init.sql`
2. `0002_hardening.sql`
3. `0003_shared_expenses.sql`
4. `0004_private_expenses.sql`
5. `0005_payments_balances.sql`
6. `0006_inbox_reminders_receipts.sql`
7. `0007_trip_flow_and_permissions.sql`

Then run `supabase/verify.sql`. Continue only when the result says **ALL CHECKS PASSED**.

See [MIGRATIONS.md](./MIGRATIONS.md) for detailed instructions.

### 2. Add your local settings

From the project folder, open PowerShell and run:

```powershell
Copy-Item .env.example .env.local
```

Open `.env.local` and fill in these values from your Supabase project:

- `NEXT_PUBLIC_SUPABASE_URL` — your Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — your anon/publishable key
- `NEXT_PUBLIC_APP_URL` — use `http://localhost:3000` for local development

**Never put a Supabase `service_role` or secret key in `.env.local` or in GitHub.** Do not share `.env.local`.

### 3. Install and start the app

Run these commands from the project folder:

```powershell
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.


## Useful commands

```powershell
npm run dev        # Start the local development server
npm run build      # Build the app for production
npm start          # Run the production build locally
npm run typecheck  # Check TypeScript types
npm run lint       # Check code style
npm test           # Run the unit tests
```

