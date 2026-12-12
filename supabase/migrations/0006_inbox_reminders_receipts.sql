-- Order guard: stops with a clear message if the previous migration has not been run.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0005_payments_balances') then
    raise exception 'Run supabase/migrations/0005_payments_balances.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- 0006: expense inbox (drafts), reminders, end-of-day review state, shared receipts + storage policy hardening. Run AFTER 0001-0005.

-- ===== 1. Expense inbox. Drafts are PRIVATE to their owner (they may be about private spending). Nothing here touches balances. =====
create table if not exists expense_drafts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  owner_id uuid not null default auth.uid() references profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  category text not null default 'other' check (char_length(category) <= 40),
  spent_on date not null default current_date,
  note text check (note is null or char_length(note) <= 2000),
  intended text not null default 'shared' check (intended in ('shared','private')),
  status text not null default 'open' check (status in ('open','converted','dismissed')),
  source text not null default 'manual' check (source in ('manual','ocr')),
  ocr_currency text check (ocr_currency is null or ocr_currency ~ '^[A-Z]{3}$'),
  receipt_path text check (receipt_path is null or (receipt_path like owner_id::text || '/%' and receipt_path !~ '(^|/)\.\.(/|$)')),
  converted_kind text check (converted_kind in ('shared','private')), converted_id uuid,
  created_at timestamptz not null default now());
create unique index if not exists expense_drafts_no_dupes on expense_drafts (owner_id, trip_id, lower(title), coalesce(amount_minor, 0), spent_on) where status = 'open';
create index if not exists expense_drafts_owner_id_trip_id_status_idx on expense_drafts (owner_id, trip_id, status);
alter table expense_drafts enable row level security;
revoke all on expense_drafts from anon, authenticated;
drop policy if exists drafts_select on expense_drafts;
create policy drafts_select on expense_drafts for select using (owner_id = auth.uid());
drop policy if exists drafts_insert on expense_drafts;
create policy drafts_insert on expense_drafts for insert with check (owner_id = auth.uid() and is_trip_member(trip_id) and status = 'open');
drop policy if exists drafts_update on expense_drafts;
create policy drafts_update on expense_drafts for update using (owner_id = auth.uid()) with check (owner_id = auth.uid() and status in ('open','dismissed'));
drop policy if exists drafts_delete on expense_drafts;
create policy drafts_delete on expense_drafts for delete using (owner_id = auth.uid());

create or replace function convert_draft_private(p_draft uuid, p_title text, p_amount bigint, p_category text, p_date date, p_notes text, p_force boolean default false) returns uuid
language plpgsql security definer set search_path=public as $$
declare d expense_drafts; pid uuid; begin
  select * into d from expense_drafts where id = p_draft for update;      -- row lock: two clicks / two tabs cannot both convert
  if not found or d.owner_id <> auth.uid() then raise exception 'not found'; end if;
  if d.status <> 'open' then raise exception 'already handled'; end if;
  if not is_trip_member(d.trip_id) then raise exception 'not a trip member'; end if;
  if not p_force and exists (select 1 from private_expenses where owner_id = auth.uid() and trip_id = d.trip_id and amount_minor = p_amount
       and lower(title) = lower(trim(p_title)) and spent_at::date = p_date) then raise exception 'duplicate'; end if;
  insert into private_expenses(trip_id, owner_id, title, amount_minor, category, notes, spent_at, receipt_path)
    values (d.trip_id, auth.uid(), trim(p_title), p_amount, coalesce(nullif(trim(p_category),''),'other'), p_notes, (p_date::text || 'T12:00:00Z')::timestamptz, d.receipt_path) returning id into pid;
  update expense_drafts set status = 'converted', converted_kind = 'private', converted_id = pid where id = p_draft;
  return pid; end $$;

create or replace function convert_draft_shared(p_draft uuid, p_title text, p_amount bigint, p_category text, p_method text, p_payer uuid, p_spent_at timestamptz, p_notes text, p_parts jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare d expense_drafts; e uuid; begin
  select * into d from expense_drafts where id = p_draft for update;
  if not found or d.owner_id <> auth.uid() then raise exception 'not found'; end if;
  if d.status <> 'open' then raise exception 'already handled'; end if;
  e := add_shared_expense(d.trip_id, p_title, p_amount, p_category, p_method, p_payer, p_spent_at, p_notes, p_parts);   -- all membership/split checks live there
  update expense_drafts set status = 'converted', converted_kind = 'shared', converted_id = e where id = p_draft;
  return e; end $$;

-- ===== 2. Reminders (in-app only). One live reminder per user+trip+kind; it re-opens only when the underlying state CHANGES. =====
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade, trip_id uuid not null references trips on delete cascade,
  kind text not null check (kind in ('join_requests','unsettled_balance','payment_confirmation','expense_review')),
  title text not null, body text not null, link text not null, state_hash text not null,
  created_at timestamptz not null default now(), read_at timestamptz, dismissed_at timestamptz,
  unique (user_id, trip_id, kind));
alter table notifications enable row level security;
revoke all on notifications from anon, authenticated;
drop policy if exists notif_select on notifications;
create policy notif_select on notifications for select using (user_id = auth.uid());
drop policy if exists notif_update on notifications;
create policy notif_update on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function _upsert_reminder(p_user uuid, p_trip uuid, p_kind text, p_title text, p_body text, p_link text, p_hash text) returns void
language sql security definer set search_path=public as $$
  insert into notifications(user_id, trip_id, kind, title, body, link, state_hash) values (p_user, p_trip, p_kind, p_title, p_body, p_link, p_hash)
  on conflict (user_id, trip_id, kind) do update set title = excluded.title, body = excluded.body, link = excluded.link,
    read_at = case when notifications.state_hash is distinct from excluded.state_hash then null else notifications.read_at end,
    dismissed_at = case when notifications.state_hash is distinct from excluded.state_hash then null else notifications.dismissed_at end,
    state_hash = excluded.state_hash $$;

-- Reminder text contains ONLY shared information about the caller (counts, own shared balance) - never private expense data.
create or replace function refresh_all_reminders() returns integer language plpgsql security definer set search_path=public as $$
declare me uuid := auth.uid(); t record; cur text; n bigint; amt bigint; bal bigint; is_admin boolean; begin
  if me is null then raise exception 'auth required'; end if;
  delete from notifications where user_id = me and trip_id not in (select trip_id from trip_members where user_id = me and status = 'approved');
  for t in select m.trip_id, m.role from trip_members m where m.user_id = me and m.status = 'approved' loop
    select currency into cur from trips where id = t.trip_id; is_admin := t.role = 'admin';
    select count(*) into n from trip_members where trip_id = t.trip_id and status = 'pending';
    if is_admin and n > 0 then perform _upsert_reminder(me, t.trip_id, 'join_requests', 'Join requests waiting', n || case when n = 1 then ' person is' else ' people are' end || ' waiting for your approval.', '/trips/' || t.trip_id || '#req', n::text);
    else delete from notifications where user_id = me and trip_id = t.trip_id and kind = 'join_requests'; end if;
    select net into bal from trip_net(t.trip_id, true) where user_id = me;
    if coalesce(bal, 0) <> 0 then perform _upsert_reminder(me, t.trip_id, 'unsettled_balance', 'Unsettled balance',
        case when bal < 0 then 'You owe ' else 'You are owed ' end || (abs(bal) / 100) || '.' || lpad((abs(bal) % 100)::text, 2, '0') || ' ' || cur || ' in this trip.', '/trips/' || t.trip_id || '/balances', bal::text);
    else delete from notifications where user_id = me and trip_id = t.trip_id and kind = 'unsettled_balance'; end if;
    select count(*), coalesce(sum(amount_minor), 0) into n, amt from settlements where trip_id = t.trip_id and to_user = me and status = 'submitted';
    if n > 0 then perform _upsert_reminder(me, t.trip_id, 'payment_confirmation', 'Payment waiting for your confirmation', n || case when n = 1 then ' payment is' else ' payments are' end || ' waiting for you to confirm.', '/trips/' || t.trip_id || '/balances', n || ':' || amt);
    else delete from notifications where user_id = me and trip_id = t.trip_id and kind = 'payment_confirmation'; end if;
    select count(*) into n from expense_drafts where owner_id = me and trip_id = t.trip_id and status = 'open';
    if n > 0 then perform _upsert_reminder(me, t.trip_id, 'expense_review', 'Expenses to review', 'You have ' || n || ' saved expense' || case when n = 1 then '' else 's' end || ' in your inbox to review.', '/trips/' || t.trip_id || '/inbox', n::text);
    else delete from notifications where user_id = me and trip_id = t.trip_id and kind = 'expense_review'; end if;
  end loop;
  return (select count(*)::int from notifications where user_id = me and read_at is null and dismissed_at is null); end $$;

-- ===== 3. End-of-day review: each member marks their own review done (private to them). =====
create table if not exists daily_reviews (user_id uuid not null references profiles on delete cascade, trip_id uuid not null references trips on delete cascade,
  review_date date not null, completed_at timestamptz not null default now(), primary key (user_id, trip_id, review_date));
alter table daily_reviews enable row level security;
revoke all on daily_reviews from anon, authenticated;
drop policy if exists reviews_select on daily_reviews;
create policy reviews_select on daily_reviews for select using (user_id = auth.uid());
create or replace function complete_review(p_trip uuid, p_date date) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  if p_date is null or p_date > current_date + 1 or p_date < current_date - 31 then raise exception 'invalid review date'; end if;
  insert into daily_reviews(user_id, trip_id, review_date) values (auth.uid(), p_trip, p_date) on conflict do nothing; end $$;

-- ===== 4. Shared receipts: a receipt must live in its own trip's folder; attaching one changes no money, so it is allowed even on locked expenses. =====
alter table shared_expenses drop constraint if exists se_receipt_trip;
alter table shared_expenses add constraint se_receipt_trip check (receipt_path is null or (receipt_path like trip_id::text || '/%' and receipt_path !~ '(^|/)\.\.(/|$)'));
create or replace function set_expense_receipt(p_expense uuid, p_path text) returns void language plpgsql security definer set search_path=public as $$
declare ex shared_expenses; begin
  select * into ex from shared_expenses where id = p_expense for update;
  if not found or ex.deleted_at is not null or not is_trip_member(ex.trip_id) then raise exception 'not found'; end if;
  if auth.uid() <> ex.created_by and not is_trip_admin(ex.trip_id) then raise exception 'only the creator or an admin may change the receipt'; end if;
  if p_path is not null and p_path !~ ('^' || ex.trip_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then raise exception 'invalid receipt path'; end if;
  update shared_expenses set receipt_path = p_path, updated_at = now() where id = p_expense;
  insert into audit_events(trip_id, actor_id, action, entity, entity_id) values (ex.trip_id, auth.uid(), 'expense.receipt', 'shared_expense', p_expense); end $$;

-- Storage: split the old catch-all policies. Shared: members read/upload (valid path only); only the uploader or an admin may replace/delete.
drop policy if exists shared_receipts_members on storage.objects;
drop policy if exists private_receipts_owner on storage.objects;
drop policy if exists shared_receipts_select on storage.objects;
create policy shared_receipts_select on storage.objects for select using (bucket_id = 'shared-receipts' and is_trip_member(safe_uuid((storage.foldername(name))[1])));
drop policy if exists shared_receipts_insert on storage.objects;
create policy shared_receipts_insert on storage.objects for insert with check (bucket_id = 'shared-receipts' and is_trip_member(safe_uuid((storage.foldername(name))[1]))
  and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
drop policy if exists shared_receipts_update on storage.objects;
create policy shared_receipts_update on storage.objects for update using (bucket_id = 'shared-receipts' and (owner = auth.uid() or is_trip_admin(safe_uuid((storage.foldername(name))[1]))))
  with check (bucket_id = 'shared-receipts' and (owner = auth.uid() or is_trip_admin(safe_uuid((storage.foldername(name))[1]))));
drop policy if exists shared_receipts_delete on storage.objects;
create policy shared_receipts_delete on storage.objects for delete using (bucket_id = 'shared-receipts' and (owner = auth.uid() or is_trip_admin(safe_uuid((storage.foldername(name))[1]))));
drop policy if exists private_receipts_select on storage.objects;
create policy private_receipts_select on storage.objects for select using (bucket_id = 'private-receipts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists private_receipts_insert on storage.objects;
create policy private_receipts_insert on storage.objects for insert with check (bucket_id = 'private-receipts' and name ~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));
drop policy if exists private_receipts_update on storage.objects;
create policy private_receipts_update on storage.objects for update using (bucket_id = 'private-receipts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'private-receipts' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists private_receipts_delete on storage.objects;
create policy private_receipts_delete on storage.objects for delete using (bucket_id = 'private-receipts' and (storage.foldername(name))[1] = auth.uid()::text);

revoke execute on function convert_draft_private, convert_draft_shared, _upsert_reminder, refresh_all_reminders, complete_review, set_expense_receipt from public, anon;
revoke execute on function _upsert_reminder from authenticated;

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0006_inbox_reminders_receipts') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
