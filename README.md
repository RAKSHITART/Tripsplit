<<<<<<< HEAD
# TripSplit
Plan the trip together. Split the expenses fairly. Friends join by invitation, the admin approves them, shared expenses are split (equal, exact, percentage or weighted) with exact money, personal expenses stay private (even from the admin), and payments are confirmed by people, never assumed.

**Start here:** `SETUP-WINDOWS.md` (plain-language setup) - `MIGRATIONS.md` (database, with `supabase/verify.sql`) - `DEPLOYMENT.md` - `HOSTED_TEST_CHECKLIST.md` - `SECURITY.md`.

## Features
Sign up, sign in, email confirmation and password reset - trips with dates and description - invitation link/code with copy and native share, regenerate, revoke, expiry - join requests, approve/decline/remove/leave - shared expenses (4 split methods, live preview, duplicate warning, receipts, edit/delete with a lock after payments) - private expenses (owner only, receipts, CSV) - balances, suggested transfers, payments (pending/confirmed/rejected/cancelled), UPI link with copy fallback - expense inbox, optional receipt reading, end-of-day review, in-app reminders - trip overview, CSV exports - Privacy, Terms, Contact, custom 404, SEO files and app icons.
Accounting: net = paid - assigned shares + confirmed payments sent - received (shared only). Integer minor units; largest-remainder rounding. One currency per trip.

## Commands
`npm install` | `npm run dev` | `npm run build && npm start` | `npm run typecheck` | `npm run lint` | `npm test` | `npm run test:db` | `npm run test:migrations` | `npm run test:e2e` | `npm run test:browser` | `npm run seed:demo`

## How it was tested, and what that does NOT prove
| Suite | What it covers | Needs |
|---|---|---|
| `npm test` (93 tests, 73 run without a database) | splits, balances, transfers, UPI, CSV, OCR parsing, forms, live split preview, redirects, HTTPS rule, colour contrast of the design tokens, static guards | nothing |
| `npm run test:db` (83) | the SQL migrations, row level security, functions, race conditions, and every PostgREST call the app makes | PostgreSQL 16 (+PostgREST auto-downloaded) |
| `npm run test:migrations` | fresh install, repeat runs, single-file re-runs, wrong order, empty-database report, and **upgrading a database created by the original migrations** on a Supabase-like setup | PostgreSQL 16 |
| `npm run test:e2e` (18 + 2 seed) | the REAL Next.js server and server actions driven form by form by many users: sign-up, confirmation and reset, invitations, approval, shared/private expenses, balances, payments, receipts, inbox, reminders; security checks; public pages; an automated accessibility scan (axe-core) of every page type; link crawls | PostgreSQL 16 + a local stand-in for Supabase |
| `npm run test:browser` | Playwright, desktop and phone layouts | a real Supabase project and a browser. **Never run by the author** |
**Not verified:** anything on a real hosted Supabase project; any real browser (layout, looks, mobile behaviour, copy/share buttons, native share); real email delivery; Windows; OCR with the real provider; page-load speed; the visual design has not been seen by the author, only its HTML structure, contrast numbers and accessibility rules were checked.

## Limits
No email/push notifications (reminders are in-app). No currency conversion. No negative/refund expenses (add a correcting expense). Rejecting a payment has no reason field. Money assumes 2 decimal places. Account deletion is by request to the site operator. No CAPTCHA and no full Content-Security-Policy. Design uses original SVG line art; no photographs are included (no licensed images were available), add your own under `public/` if you want destination photos.
=======
Plan the trip together. Split the expenses fairly. Friends join by invitation, the admin approves them, shared expenses are split (equal, exact, percentage or weighted) with exact money, personal expenses stay private (even from the admin), and payments are confirmed by people, never assumed.
>>>>>>> 9bd90598f13ea5938797a2a8855695035c634d8d
