# TripSplit: setup for beginners (Windows)

This guide takes you from a zip file to a working copy of TripSplit on your own computer, connected to your own free Supabase project.
Plain words are used on purpose. If a step does not match what you see, stop and re-read it; nothing here can break your computer.

> **Never paste your passwords or keys into a chat, email or screenshot.** You will type them only into a file on your own computer (`.env.local`).

**What works today:** sign up and sign in (with email confirmation and password reset), create trips, invite friends by link or code, approve or decline them, shared expenses (4 ways to split, with a live preview), private expenses that only you can see (even the trip admin cannot), balances and suggested transfers, payments with manual confirmation, a "Pay with UPI" link, receipts, an expense inbox, an end-of-day review, reminders, CSV downloads.
**Not included:** email/push notifications for reminders (they appear inside the app), currency conversion, refunds as negative amounts (add a correcting expense), automatic bank confirmation of payments.
**Honest status:** this guide and the app have been tested on a Linux test machine with a stand-in for Supabase, **not** on your Supabase project or on Windows. Use `HOSTED_TEST_CHECKLIST.md` to test your own project; tell us what fails.

---
## Step 1. Install Node.js (once)
1. Go to <https://nodejs.org> and download the **LTS** version. Run the installer and click Next until it finishes.
2. Unzip `tripsplit.zip` to a simple place such as `C:\tripsplit` (right-click > Extract All).
3. Open that folder, click in the address bar, type `powershell`, press Enter. A blue window opens **inside the folder**.
4. Type `node -v` and press Enter. You should see a version number.

## Step 2. Install the app's parts
In the blue window: `npm install`  (a few minutes; warnings are normal, red "npm error" lines are not).

## Step 3. Create your Supabase project
1. Sign up at <https://supabase.com> > **New project**. Pick any name, choose a region near you, set a database password and **save it somewhere private** (the app does not need it).
2. Wait until the project says it is ready.

## Step 4. Create the database (migrations)
Follow **`MIGRATIONS.md`**: in Supabase **SQL Editor**, run these files **in order, once each**:
`0001_init.sql`, `0002_hardening.sql`, `0003_shared_expenses.sql`, `0004_private_expenses.sql`, `0005_payments_balances.sql`, `0006_inbox_reminders_receipts.sql`, `0007_trip_flow_and_permissions.sql`, `0008_ocr_quota.sql`, `0009_mfa_enforcement.sql`.
"Success. No rows returned" is **normal**.
Then paste **`supabase/verify.sql`** and press Run. The first row must say **ALL CHECKS PASSED**. If it lists problems, `MIGRATIONS.md` explains what to do.

## Step 5. Tell Supabase about your website address (needed for email links)
1. Supabase > **Authentication** > **URL Configuration**.
2. **Site URL**: `http://localhost:3000` (later, your real website address).
3. **Redirect URLs** > Add: `http://localhost:3000/auth/callback` (later also `https://your-domain.com/auth/callback`). Save.
4. Supabase > **Authentication** > **Sign In / Providers** > **Email**. Decide about **Confirm email**:
   * **On** (default, recommended for a real site): people must click a link in an email. Free Supabase projects can send only a few emails per hour, so testing with many accounts will hit an "email rate limit" message.
   * **Off** (easiest while testing alone): people can sign in immediately. Turn it back on before you share the site.

## Step 6. Connect the app to Supabase (environment variables)
An **environment variable** is a setting kept in a private file next to the code, so secrets are never inside the code.
1. Supabase > **Project Settings** (gear icon) > **API**. You need two things: the **Project URL** and the **anon / publishable key**. **Never** use the `service_role` or "secret" key.
2. In PowerShell: `Copy-Item .env.example .env.local`
3. Open `.env.local` in Notepad. Replace the placeholders:
   * `NEXT_PUBLIC_SUPABASE_URL` = your Project URL
   * `NEXT_PUBLIC_SUPABASE_ANON_KEY` = your anon / publishable key
   * `NEXT_PUBLIC_APP_URL` = `http://localhost:3000` (your real address when you publish)
4. Save. Keep this file private.

## Step 7. Start the app
`npm run dev`, then open <http://localhost:3000>. Stop it any time with Ctrl+C. After changing `.env.local`, stop and start again.

## Step 8. Try the whole flow (you need two people or two browsers)
1. **Create your account** (top right), then **Create Your Trip**. You become the admin. After saving you see **Invite friends** with a link.
2. Click **Copy link**. Open a **private/incognito window**, paste the link, create a second account, and press **Ask to join this trip**.
3. Back as the admin: **Members** > **Approve**. The second person can now see the trip.
4. **Expenses** > **Add expense**: try "By exact amounts" and untick someone. Watch the **Split preview** change.
5. **My private expenses** (lock icon): add one. Check the other account and the admin cannot see it.
6. **Balances** shows who owes whom. The person who owes clicks **Pay**, then **I have paid**. The other person opens **Settlements** and confirms.
For a full checklist with expected results, see `HOSTED_TEST_CHECKLIST.md`.

## When something goes wrong
| What you see | What it means / what to do |
|---|---|
| "The database is not fully set up yet: the create_trip function was not found" | Migrations 0001 to 0009 are not all applied. Run them in order, then `verify.sql`. |
| "permission denied" when creating a trip or joining | Run `0007` again (it re-applies all permissions), then `verify.sql`. |
| "Could not reach Supabase" / "Invalid API key" | Check `NEXT_PUBLIC_SUPABASE_URL` and the key in `.env.local`, then restart `npm run dev`. |
| Sign-up says "email rate limit" / no email arrives | Free projects send few emails. Wait, or turn **Confirm email** off while testing (Step 5). Check spam. |
| Clicking the email link shows "invalid or has expired" | Open the link in the **same browser** you signed up in, within an hour. If you already clicked once, just sign in. Check the **Redirect URLs** in Step 5. |
| Invitation links say `localhost` on your real website | Set `NEXT_PUBLIC_APP_URL` to your real address and redeploy. |
| "You have created a lot of trips today" | A safety limit of 20 trips a day. |
| Page says "Something went wrong" | Check the PowerShell window for the error and run `verify.sql`. |
| I ran a migration twice | That is fine; they are safe to repeat. |

## Optional extras
* **Receipt reading (OCR):** needs an Anthropic API key. Add `OCR_PROVIDER=anthropic` and `OCR_API_KEY=...` to `.env.local` (never share it). You always check the result before it is saved. Not tested with the real service.
* **Demo data:** `npm run seed:demo` creates 4 fictional people and one trip. It needs your **service_role** key **only for that one command** (PowerShell: `$env:ALLOW_DEMO_SEED="true"; $env:SUPABASE_URL="..."; $env:SUPABASE_ANON_KEY="..."; $env:SUPABASE_SERVICE_ROLE_KEY="..."; npm run seed:demo`). Never put that key in `.env.local`. Do not use it on a project with real data.
* **Using it on your phone:** the easiest way is to publish it (see `DEPLOYMENT.md`) and open the real address. Over your home Wi-Fi in development mode the address is `http://YOUR-PC-IP:3000` and Windows Firewall may ask for permission; this is untested.
* **Publishing:** see `DEPLOYMENT.md`.

## Useful commands
`npm run dev` start | `npm run build` then `npm start` production mode | `npm run typecheck` | `npm run lint` | `npm test` unit tests.
Database and full-app tests (`npm run test:db`, `npm run test:migrations`, `npm run test:e2e`) need PostgreSQL 16 on Linux/macOS/WSL and are for developers.
