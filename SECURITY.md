# TripSplit security notes 
**Privacy boundary:** `private_expenses` has owner-only RLS (select/insert/update/delete) and NO admin/member policy. Insert/update require
`owner_id = auth.uid()` and trip membership. Private receipts: bucket `private-receipts`, path `<uid>/...`, owner-only storage policy.
**Shared data:** read via `is_trip_member()` (status='approved'). All shared writes go through SECURITY DEFINER functions; clients have no
insert/update/delete grants on shared tables (least-privilege grants in 0002). `trips.invite_code` is not selectable by clients (admin-only `get_invite_code`).
**Money:** integer minor units; balances recomputed in SQL (`trip_net`), never trusted from the client.
**Settlements:** idempotency key + trip-row lock + bound by outstanding debt (pending payments reserved). Payer can never confirm own payment.
**Rules for app code:** never use the service-role key on private-expense/receipt/export paths; use explicit column lists on `trips` (`select *` is denied);
never log expense contents; exports must run as the caller (RLS) and use `csvRow`.
**Splits:** computed in the database (`compute_splits`); clients send only `{user_id, value}`. SQL output is tested equal to the TypeScript implementation on 300 random cases.
**Edit/delete rule:** a shared expense can be edited/deleted only by its creator or an admin, and only while NO submitted/confirmed settlement exists in the trip created after it (`expense_locked`). Edits keep a snapshot in `shared_expense_revisions`; deletes are soft. Edit/delete lock the trip row, so they cannot race a settlement.
**Join abuse:** 10 wrong invite codes/hour/user, then refused (`join_failures`, not readable by clients).
**Private expenses (verified):** no policy other than owner-only exists on `private_expenses`; there is no admin path. Tested through direct SQL AND through PostgREST HTTP
(list, by id, filter, count, embed through `trips`, update, delete, owner spoofing, handing a row to someone else, anon, forged and expired tokens). Mutation checks: adding an
admin-read policy, or letting admins read receipt files, makes the tests fail. `receipt_path` must start with the owner's own id (constraint), receipts are streamed by a server route
running as the signed-in user (no public or signed URLs), file type is decided from the file's bytes, and the CSV export is owner-only and formula-safe.
**Private vs shared money:** private expenses are not read by `trip_net`, settlements, audit events, revisions or any shared export (tested).
**Private limitations:** after leaving a trip an owner can still read and delete their rows but not add or edit; the Next.js server actions and route handlers have NOT been exercised at runtime
(no Supabase Auth available here) - only the database and PostgREST layers were; table-size statistics (`pg_class`) are not per-user and were not considered a leak.
**Payments & UPI (verified in DB + HTTP tests):** `record_payment` (idempotency key, trip-row lock, amount bounded by what the payer owes AND the recipient is owed, pending reserved);
statuses submitted/confirmed/rejected/cancelled; only the recipient (or an admin who is NOT the payer) confirms or rejects, once; only the payer cancels, only while pending; cancel-vs-confirm races tested.
Opening a UPI app records nothing: the payment exists only after the explicit "I have paid" submit and still needs the recipient's confirmation. The pay page recomputes amount and recipient from
database figures. UPI IDs are NOT readable via profile reads (column grants); only `my_profile()` (own) and `payee_upi()` (caller currently owes that person) return them. A bug found by the tests:
the UPI format check in 0001 was an invalid PostgreSQL regex and would have rejected every UPI ID - replaced in 0005. Rejection has no reason field (it is the dispute outcome); refunds are modelled as correcting expenses.
**Overview & exports:** the trip overview reads only shared_expenses, balances and the audit feed (which never contains private data - tested); a static test fails the build if any shared page queries private_expenses or mentions the service-role key.
The shared CSV runs as the caller under RLS (pending/outsiders get 404) and is formula-injection safe in every text cell. A bug found by running the app's real queries against PostgREST: member lists used an ambiguous embed (HTTP 300) and would have shown no members - fixed and guarded.
**Known gaps (updated):** amounts assume 2 decimal places for every currency; expense dates are stored as noon UTC (date only); the form does not keep typed values after a validation error.
Tests emulate Supabase (auth.uid(), roles, storage schema) on plain Postgres 16; they do NOT prove behaviour on a real Supabase project.


## Inbox, reminders, receipts, OCR (migration 0006)
- **Drafts** (`expense_drafts`) are owner-only like private expenses; converting uses one locked database call (`convert_draft_shared` / `convert_draft_private`) so a draft can become an expense once, never twice (6-way race tested). Drafts never touch balances.
- **Reminders** (`notifications`): one live row per user + trip + kind, re-opened only when the underlying state changes, auto-removed when resolved. Text contains counts and the caller's OWN shared balance only; tests assert private strings never appear. Clients can read and mark their own, never create.
- **Receipts:** private bucket path must be `<own uid>/<uuid>.(jpg|png|webp)`; shared bucket `<trip id>/<uuid>.<ext>`; members read, only the uploader or an admin can replace/delete; rows cannot point outside their own folder. File type is decided from the file's bytes. An OCR scan is stored in the PRIVATE bucket and only copied to the shared bucket when the user confirms a shared expense.
- **OCR output is untrusted:** only well-formed merchant/date/amount/currency survive (negative amounts, bad dates, long or markup-laden text, injected instructions are dropped); the user must confirm. Server-side key only.
- **Defence in depth:** app pages also filter private data by owner, so a database policy regression would not show in the UI. The end-to-end suite therefore also hits the REST and storage APIs directly with the admin's own token; deliberately breaking the policies makes it fail.

## Bugs found only by running the real app (all fixed and guarded)
1. Member lists used an ambiguous PostgREST embed (HTTP 300) and would have been empty. 2. The UPI-format constraint in migration 0001 was an invalid PostgreSQL regex and rejected every UPI ID. 3. Next.js Server Actions reject bodies over 1 MB by default, which would have broken most phone receipt photos (`next.config.mjs`). 4. The OCR parser stripped a minus sign, turning -5 into 5. 5. Forms defaulted to the UTC date while the review page used the trip time zone.


## Trip creation, invitations, accounts (migration 0007 and the web layer)
- **Invite codes** are 24 hex characters from the database's built-in random UUID generator (no extension), unique per trip, valid for 30 days, regenerable and revocable by the admin only. `trips.invite_code` is not readable by clients; admins read it through `get_invite()`. Wrong codes are counted (10 per hour per user, shared by preview and join), recorded and answered with a uniform "not recognised".
- **Join states** are explicit and never raise confusing errors: valid, unknown, revoked, expired, already a member/pending, rejected, removed. Joining reveals no trip content before approval; the preview shows only the trip name and the admin's display name to someone who holds the code.
- **Profiles self-heal** (`ensure_profile`) so a user who signed up before the trigger existed can still create trips; a daily cap of 20 trips per user limits abuse.
- **Auth:** email confirmation and password reset complete through `/auth/callback` (PKCE code exchange or token hash). Reset requests give the same answer whether or not an account exists. After sign-in only same-site paths are accepted for redirects (open-redirect tests cover `//host`, `https://host`, `/\host`, `javascript:`). A short-lived HttpOnly cookie remembers where an invited visitor was heading.
- **Cookies:** auth cookies are HttpOnly, SameSite=Lax and Secure in production. No analytics or tracking cookies exist.
- **Transport and headers:** production redirects http to https (never for localhost), sends HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy` and a restrictive `Permissions-Policy`; `X-Powered-By` is removed. A Content-Security-Policy with a per-request script nonce is set in `proxy.ts` (inline styles are allowed).
- **Bots and abuse:** a hidden honeypot field on sign-up, sign-in and password reset; rate limits per IP (auth forms), per account (10 failed sign-ins per 15 minutes) and per user (joining, uploads, scans), in memory or in a shared store; these guard the app only, not direct calls to Supabase; database-level limits on wrong invite codes and trip creation. CAPTCHA is not included.
- **Permissions** are asserted in one place (migration 0007) and re-checked by `supabase/verify.sql`, including "no admin policy on private expenses", "no direct reads of invite codes or UPI IDs", and "anonymous visitors cannot call app functions".
- **Secrets:** only the anon/publishable key is used by the app. The service-role key is used solely by the optional demo-seed script when you run it; OCR keys are server-side only.

## Bugs found on the way to real Supabase (fixed, with regression tests)
1. Profile missing for users who signed up before the migrations: trip creation failed with a foreign-key error and a generic message. 2. `regenerate_invite` / revoke needed `pgcrypto`, invisible to functions on Supabase. 3. Re-running or re-ordering migrations could fail or resurrect superseded (even insecure) functions, policies and broader grants; now idempotent, order-guarded, with each definition in one place. 4. No auth callback route: email-confirmation and reset links could never sign anyone in. 5. "Force HTTPS" also redirected `http://localhost`, breaking `npm start` locally. 6. A logged-out invited visitor who used the header "Create account" button lost the invitation (now remembered). 7. Trip cards skipped heading levels (found by automated accessibility scan).

## Two-step sign-in (TOTP)
Optional. The app redirects password-only sessions to the code page and its server refuses their data and file requests. Migration 0009 also enforces this in the database (a PostgREST pre-request check) and in file storage.
