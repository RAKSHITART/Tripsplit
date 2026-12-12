-- TripSplit database verification. Paste ALL of this into the Supabase SQL Editor and press Run.
-- It changes nothing. It returns ONE table: the first row is the summary, then every problem (if any), then every OK check.
-- (Statements that create tables/functions/policies correctly show "Success. No rows returned". That is normal; THIS script is how you check the real state.)
with
tbl(name) as (values ('app_migrations'),('profiles'),('trips'),('trip_members'),('shared_expenses'),('shared_expense_splits'),('private_expenses'),('settlements'),('audit_events'),
  ('shared_expense_revisions'),('join_failures'),('expense_drafts'),('notifications'),('daily_reviews'),('ocr_usage')),
fn(sig) as (values ('handle_new_user()'),('is_trip_member(uuid)'),('is_trip_admin(uuid)'),('shares_trip(uuid)'),('safe_uuid(text)'),('admin_sees_pending(uuid)'),('ensure_profile()'),
  ('create_trip(text,text,text,date,date,text)'),('update_trip(uuid,text,text,date,date,text)'),('request_join(text)'),('invite_preview(text)'),('decide_member(uuid,uuid,boolean)'),
  ('regenerate_invite(uuid,boolean)'),('revoke_invite(uuid)'),('get_invite(uuid)'),('get_invite_code(uuid)'),('remove_member(uuid,uuid)'),('leave_trip(uuid)'),('compute_splits(bigint,text,jsonb)'),
  ('add_shared_expense(uuid,text,bigint,text,text,uuid,timestamptz,text,jsonb)'),('edit_shared_expense(uuid,text,bigint,text,text,uuid,timestamptz,text,jsonb)'),('delete_shared_expense(uuid)'),
  ('set_expense_receipt(uuid,text)'),('trip_net(uuid,boolean)'),('trip_balances(uuid)'),('record_payment(uuid,uuid,bigint,text,date,text,text)'),('record_settlement(uuid,uuid,bigint,text)'),
  ('confirm_settlement(uuid,boolean)'),('cancel_settlement(uuid)'),('my_profile()'),('payee_upi(uuid,uuid)'),('convert_draft_private(uuid,text,bigint,text,date,text,boolean)'),
  ('convert_draft_shared(uuid,text,bigint,text,text,uuid,timestamptz,text,jsonb)'),('refresh_all_reminders()'),('complete_review(uuid,date)'),('use_ocr_quota()'),('mfa_ok()'),('require_mfa()')),
pol(tbl, name) as (values ('public.profiles','profiles_read'),('public.profiles','profiles_update'),('public.profiles','profiles_admin_pending'),('public.trips','trips_read'),('public.trip_members','members_read'),
  ('public.shared_expenses','shared_read'),('public.shared_expense_splits','splits_read'),('public.settlements','settlements_read'),('public.audit_events','audit_read'),
  ('public.private_expenses','private_select'),('public.private_expenses','private_insert'),('public.private_expenses','private_update'),('public.private_expenses','private_delete'),
  ('public.shared_expense_revisions','revisions_read'),('public.expense_drafts','drafts_select'),('public.expense_drafts','drafts_insert'),('public.expense_drafts','drafts_update'),('public.expense_drafts','drafts_delete'),
  ('public.notifications','notif_select'),('public.notifications','notif_update'),('public.daily_reviews','reviews_select'),
  ('storage.objects','shared_receipts_select'),('storage.objects','shared_receipts_insert'),('storage.objects','shared_receipts_update'),('storage.objects','shared_receipts_delete'),
  ('storage.objects','private_receipts_select'),('storage.objects','private_receipts_insert'),('storage.objects','private_receipts_update'),('storage.objects','private_receipts_delete'),('storage.objects','mfa_required')),
col(tbl, name) as (values ('trips','invite_code'),('trips','invite_active'),('trips','invite_expires_at'),('trips','currency'),('settlements','paid_on'),('settlements','method'),('settlements','note'),
  ('shared_expenses','receipt_path'),('private_expenses','receipt_path'),('expense_drafts','receipt_path'),('expense_drafts','ocr_currency'),('profiles','upi_id')),
applied(names) as (select case when to_regclass('public.app_migrations') is not null then coalesce((xpath('//name/text()', query_to_xml('select name from public.app_migrations', false, false, '')))::text[], '{}'::text[]) else '{}'::text[] end),
mig(name) as (values ('0001_init'),('0002_hardening'),('0003_shared_expenses'),('0004_private_expenses'),('0005_payments_balances'),('0006_inbox_reminders_receipts'),('0007_trip_flow_and_permissions'),('0008_ocr_quota'),('0009_mfa_enforcement')),
checks(kind, name, ok, detail) as (
  select 'table', name, to_regclass('public.' || name) is not null, 'table public.' || name from tbl
  union all select 'row level security', name, coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.' || name)), false), 'RLS must be ON' from tbl
  union all select 'function', sig, to_regprocedure('public.' || sig) is not null, 'public.' || sig from fn
  union all select 'policy', tbl || ' / ' || name, exists (select 1 from pg_policies p where p.schemaname = split_part(tbl, '.', 1) and p.tablename = split_part(tbl, '.', 2) and p.policyname = name), 'policy exists' from pol
  union all select 'column', tbl || '.' || name, exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = tbl and c.column_name = name), 'column exists' from col
  union all select 'migration applied', name, exists (select 1 from applied a where mig.name = any (a.names)), 'recorded in app_migrations (run the files in order if missing)' from mig
  union all select 'trigger', 'on_auth_user_created on auth.users', exists (select 1 from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass and not tgisinternal), 'creates a profile at sign-up'
  union all select 'storage bucket', b, exists (select 1 from storage.buckets where id = b and public = false), 'exists and is private' from (values ('private-receipts'),('shared-receipts')) v(b)
  union all select 'storage limits', b, coalesce((select file_size_limit = 5242880 and allowed_mime_types @> array['image/jpeg','image/png','image/webp'] from storage.buckets where id = b), false), '5 MB, images only' from (values ('private-receipts'),('shared-receipts')) v(b)
  -- must NOT exist / must NOT be allowed (security regressions)
  union all select 'must not exist', 'old broad storage policies', not exists (select 1 from pg_policies where schemaname = 'storage' and policyname in ('shared_receipts_members','private_receipts_owner')), 'replaced by stricter policies in 0006'
  union all select 'must not exist', 'extra policies on private_expenses', (select count(*) from pg_policies where schemaname = 'public' and tablename = 'private_expenses') = 4, 'owner-only: exactly 4 policies, none for admins'
  union all select 'permission', 'signed-in users cannot read trips.invite_code directly', case when to_regclass('public.trips') is null then false else not has_column_privilege('authenticated', 'public.trips', 'invite_code', 'select') end, 'only admins via get_invite()'
  union all select 'permission', 'signed-in users cannot read profiles.upi_id directly', case when to_regclass('public.profiles') is null then false else not has_column_privilege('authenticated', 'public.profiles', 'upi_id', 'select') end, 'only via my_profile()/payee_upi()'
  union all select 'permission', 'signed-in users cannot write shared_expenses directly', case when to_regclass('public.shared_expenses') is null then false else not has_table_privilege('authenticated', 'public.shared_expenses', 'insert') and not has_table_privilege('authenticated', 'public.shared_expenses', 'update') end, 'only through functions'
  union all select 'permission', 'signed-in users can use private_expenses', case when to_regclass('public.private_expenses') is null then false else has_table_privilege('authenticated', 'public.private_expenses', 'insert') end, 'owner-only via RLS'
  union all select 'permission', 'anonymous visitors cannot call create_trip', coalesce(not has_function_privilege('anon', to_regprocedure('public.create_trip(text,text,text,date,date,text)'), 'execute'), false), 'anon has no access'
  union all select 'permission', 'signed-in users can call create_trip', coalesce(has_function_privilege('authenticated', to_regprocedure('public.create_trip(text,text,text,date,date,text)'), 'execute'), false), 'authenticated may execute'
  union all select 'invitation', 'invite code needs no extension', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%gen_random_bytes%')
     and coalesce((select pg_get_expr(d.adbin, d.adrelid) not ilike '%gen_random_bytes%' from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum where d.adrelid = to_regclass('public.trips') and a.attname = 'invite_code'), false), 'works on Supabase (pgcrypto lives in another schema)'
  union all select 'api safety', 'no function name is defined twice (ambiguous API calls)', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace group by proname having count(*) > 1), 'one definition per function name'
  union all select 'permission', 'internal helper functions are not callable by users', not (coalesce(has_function_privilege('authenticated', to_regprocedure('public._upsert_reminder(uuid,uuid,text,text,text,text,text)'), 'execute'), false)
     or coalesce(has_function_privilege('authenticated', to_regprocedure('public.handle_new_user()'), 'execute'), false) or coalesce(has_function_privilege('authenticated', to_regprocedure('public.expense_locked(uuid,timestamptz)'), 'execute'), false)
     or coalesce(has_function_privilege('authenticated', to_regprocedure('public.trip_net_internal(uuid)'), 'execute'), false)), 'only the app functions are public'
  union all select 'data', 'every sign-up has a profile', case when to_regclass('public.profiles') is null then false else (xpath('/row/c/text()', query_to_xml('select count(*) as c from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)', false, true, '')))[1]::text = '0' end, 'run migration 0007 to backfill missing profiles'
),
report as (select case when ok then 'OK' else 'PROBLEM' end as status, kind, name, detail from checks)
select * from (
  select case when count(*) filter (where status = 'PROBLEM') = 0 then 'ALL CHECKS PASSED' else count(*) filter (where status = 'PROBLEM') || ' PROBLEM(S) FOUND' end as status,
         'SUMMARY' as kind, count(*) || ' checks run' as name, 'Rows below: problems first, then OK items' as detail, 0 as sort from report
  union all select status, kind, name, detail, case when status = 'PROBLEM' then 1 else 2 end from report
) x order by sort, kind, name;
