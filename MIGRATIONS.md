# Database migrations (Supabase)

The database is created by **nine SQL files** in `supabase/migrations/`. Run them **in order, once each**, in the Supabase **SQL Editor**.
Every file is safe to run again, so if something goes wrong halfway, just run all nine again in order.

> **"Success. No rows returned" is normal.** Statements that create tables, functions and policies do not return rows. That message does
> NOT mean "nothing happened". To see what actually exists, run **`supabase/verify.sql`** (see below). It returns a table of checks.

## How to run a file
1. Supabase dashboard > **SQL Editor** > **New query**.
2. Open the file in Notepad, select all, copy, paste into the editor, press **Run**.
3. Look for a red error. If there is none, go to the next file. If there is one, read it, run the previous files again in order, then retry. You never need to delete your project.

## What each file does
| File | What it adds |
|---|---|
| `0001_init.sql` | Core tables: profiles, trips, members, shared expenses (+ splits), private expenses, settlements, audit log. Row Level Security (RLS) switched on. Trip creation basics, approve/decline, the two private storage buckets. Needs no extensions. |
| `0002_hardening.sql` | Sign-up trigger (creates a profile), leave/remove member, safer storage-path helper, stricter membership visibility. |
| `0003_shared_expenses.sql` | Server-side split maths (equal, exact, percentage, weighted), add/edit/delete expense with the "locked after a payment" rule, revision history, join-attempt limit. |
| `0004_private_expenses.sql` | Receipt-path safety rule for private expenses. |
| `0005_payments_balances.sql` | Balances, payments (record, confirm, reject, cancel), UPI ID privacy, fixes the UPI-ID format rule. |
| `0006_inbox_reminders_receipts.sql` | Expense inbox (drafts), reminders, end-of-day review, shared receipts, and the final storage access rules. |
| `0007_trip_flow_and_permissions.sql` | **Trip creation and invitations**: profile backfill and self-healing, secure invite codes (no extension needed), expiry, revoke, previews, trip editing, and the **one authoritative set of permissions**. Re-run it if permissions look wrong. |
| `0008_ocr_quota.sql` | Daily limit (30 per user) on automatic receipt reading. |
| `0009_mfa_enforcement.sql` | Two-step sign-in enforced by the database and file storage. |

Order is enforced: if you run a file too early it stops with a message such as *"Run supabase/migrations/0003_shared_expenses.sql first"*.
Table, column and function permissions are granted only in `0007`, so a stray re-run of an older file can never leave things too open.

## Check the result: `supabase/verify.sql`
Paste the whole file into the SQL Editor and press Run. It changes nothing. The first row says **ALL CHECKS PASSED** or **N PROBLEM(S) FOUND**,
followed by every problem (kind, name, what is wrong), then every OK item. It checks tables, columns, functions, policies, the sign-up trigger,
storage buckets and their limits, that private data has no admin access, that anonymous visitors have no access, that invite codes need no extension,
that every sign-up has a profile, and which migrations have been recorded.

## If verify.sql reports problems
1. Run the nine files again in order (0001 to 0009). Then run `verify.sql` again.
2. "migration applied ... MISSING": that file has not been run on this database. Run it.
3. "function ... MISSING" or "permission ...": run `0007`.
4. "every sign-up has a profile": run `0007` (it creates the missing profiles).
5. Still stuck? Copy only the PROBLEM rows (they contain no secrets) when asking for help.

## Things that previously went wrong on real Supabase (all fixed in this version)
* Creating a trip failed for people who signed up **before** the migrations were run (no profile row). Fixed and self-healing.
* Regenerating or turning off an invitation failed because a function needed the `pgcrypto` extension, which lives in a schema the function cannot see on Supabase. Invite codes now use a built-in function.
* Re-running a migration could stop with "already exists". Every statement is now safe to repeat.
