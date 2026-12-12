-- Order guard: stops with a clear message if the previous migration has not been run.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0002_hardening') then
    raise exception 'Run supabase/migrations/0002_hardening.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- 0003: server-side split computation, safe edit/delete with settlement lock, revision history, join rate limit.
-- Run AFTER 0001 and 0002.

-- 1. Splits are computed in the database (largest-remainder; ties by user id as text, C collation). The client sends only
--    {user_id, value}: exact=minor units, percentage=basis points (10000=100%), weight=1..1000, equal=no value.
create or replace function compute_splits(p_total bigint, p_method text, p_parts jsonb) returns table(uid uuid, share_minor bigint)
language plpgsql immutable set search_path=public as $$
declare n int; bad int; begin
  if p_total is null or p_total <= 0 then raise exception 'amount must be positive'; end if;
  if p_method is null or p_method not in ('equal','exact','percentage','weight') then raise exception 'invalid split method'; end if;
  if jsonb_typeof(p_parts) is distinct from 'array' then raise exception 'participants required'; end if;
  n := jsonb_array_length(p_parts);
  if n < 1 or n > 50 then raise exception 'between 1 and 50 participants required'; end if;
  if (select count(distinct x->>'user_id') from jsonb_array_elements(p_parts) x) <> n then raise exception 'duplicate participant'; end if;
  if p_method <> 'equal' then
    select count(*) into bad from jsonb_array_elements(p_parts) x where (x->>'value') is null or (x->>'value') !~ '^[0-9]{1,15}$';
    if bad > 0 then raise exception 'each participant needs a whole-number value'; end if;
  end if;
  if p_method = 'exact' then
    if (select sum((x->>'value')::numeric) from jsonb_array_elements(p_parts) x) <> p_total then raise exception 'exact shares must add up to the total'; end if;
    return query select (x->>'user_id')::uuid, (x->>'value')::bigint from jsonb_array_elements(p_parts) x; return;
  elsif p_method = 'percentage' then
    if (select sum((x->>'value')::numeric) from jsonb_array_elements(p_parts) x) <> 10000 then raise exception 'percentages must total 100%%'; end if;
  elsif p_method = 'weight' then
    if exists (select 1 from jsonb_array_elements(p_parts) x where (x->>'value')::numeric < 1 or (x->>'value')::numeric > 1000) then raise exception 'weights must be between 1 and 1000'; end if;
  end if;
  return query
  with p as (select (x->>'user_id')::uuid u, case when p_method = 'equal' then 1::numeric else (x->>'value')::numeric end w from jsonb_array_elements(p_parts) x),
  t as (select sum(w) ws from p),
  b as (select p.u, floor(p_total * p.w / t.ws) base, (p_total * p.w) - floor(p_total * p.w / t.ws) * t.ws rem from p, t),
  r as (select b.u, b.base, row_number() over (order by b.rem desc, b.u::text collate "C") rn from b),
  l as (select p_total - sum(r.base) lo from r)
  select r.u, (r.base + case when r.rn <= l.lo then 1 else 0 end)::bigint from r, l;
end $$;

create or replace function _check_expense_members(p_trip uuid, p_payer uuid, p_parts jsonb) returns void
language plpgsql security definer set search_path=public as $$
begin
  if jsonb_typeof(p_parts) is distinct from 'array' then raise exception 'participants required'; end if;
  if not exists (select 1 from trip_members where trip_id = p_trip and user_id = p_payer and status = 'approved') then raise exception 'payer is not a trip member'; end if;
  if exists (select 1 from jsonb_array_elements(p_parts) x where not exists
      (select 1 from trip_members m where m.trip_id = p_trip and m.user_id = (x->>'user_id')::uuid and m.status = 'approved')) then
    raise exception 'participant is not a trip member'; end if;
end $$;

-- An expense is LOCKED once any non-rejected settlement was recorded in the trip after it was created.
create or replace function expense_locked(p_trip uuid, p_created timestamptz) returns boolean language sql stable security definer set search_path=public as
$$ select exists (select 1 from settlements where trip_id = p_trip and status in ('submitted','confirmed') and created_at >= p_created) $$;

create table if not exists shared_expense_revisions (
  id bigint generated always as identity primary key,
  expense_id uuid not null references shared_expenses on delete cascade,
  revised_by uuid not null, revised_at timestamptz not null default now(),
  action text not null check (action in ('edited','deleted')), snapshot jsonb not null);
alter table shared_expense_revisions enable row level security;
revoke all on shared_expense_revisions from anon, authenticated;
drop policy if exists revisions_read on shared_expense_revisions;
create policy revisions_read on shared_expense_revisions for select
  using (exists (select 1 from shared_expenses e where e.id = expense_id and is_trip_member(e.trip_id)));

drop function if exists create_shared_expense(uuid, text, bigint, text, text, uuid, timestamptz, text, jsonb);  -- accepted client-supplied shares

create or replace function add_shared_expense(p_trip uuid, p_title text, p_amount bigint, p_category text, p_method text,
  p_payer uuid, p_spent_at timestamptz, p_notes text, p_parts jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare e uuid; begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  perform _check_expense_members(p_trip, p_payer, p_parts);
  insert into shared_expenses(trip_id,title,amount_minor,category,split_method,payer_id,spent_at,notes,created_by)
    values (p_trip, trim(p_title), p_amount, coalesce(nullif(trim(p_category),''),'other'), p_method, p_payer, coalesce(p_spent_at, now()), p_notes, auth.uid()) returning id into e;
  insert into shared_expense_splits(expense_id,user_id,share_minor) select e, c.uid, c.share_minor from compute_splits(p_amount, p_method, p_parts) c;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id,meta) values (p_trip, auth.uid(), 'expense.created', 'shared_expense', e, jsonb_build_object('amount_minor', p_amount));
  return e; end $$;

create or replace function edit_shared_expense(p_id uuid, p_title text, p_amount bigint, p_category text, p_method text,
  p_payer uuid, p_spent_at timestamptz, p_notes text, p_parts jsonb) returns void
language plpgsql security definer set search_path=public as $$
declare tid uuid; ex shared_expenses; snap jsonb; begin
  select trip_id into tid from shared_expenses where id = p_id;
  if tid is null or not is_trip_member(tid) then raise exception 'not found'; end if;
  perform 1 from trips where id = tid for update;          -- serialises against record_settlement
  select * into ex from shared_expenses where id = p_id for update;
  if ex.deleted_at is not null then raise exception 'not found'; end if;
  if auth.uid() <> ex.created_by and not is_trip_admin(tid) then raise exception 'only the creator or an admin may edit'; end if;
  if expense_locked(tid, ex.created_at) then raise exception 'locked: payments were recorded after this expense; add a correcting expense instead'; end if;
  perform _check_expense_members(tid, p_payer, p_parts);
  snap := to_jsonb(ex) || jsonb_build_object('splits', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from shared_expense_splits s where s.expense_id = p_id));
  delete from shared_expense_splits where expense_id = p_id;
  insert into shared_expense_splits(expense_id,user_id,share_minor) select p_id, c.uid, c.share_minor from compute_splits(p_amount, p_method, p_parts) c;  -- raises => whole edit rolls back
  update shared_expenses set title = trim(p_title), amount_minor = p_amount, category = coalesce(nullif(trim(p_category),''),'other'),
    split_method = p_method, payer_id = p_payer, spent_at = coalesce(p_spent_at, spent_at), notes = p_notes, updated_at = now() where id = p_id;
  insert into shared_expense_revisions(expense_id, revised_by, action, snapshot) values (p_id, auth.uid(), 'edited', snap);
  insert into audit_events(trip_id,actor_id,action,entity,entity_id,meta) values (tid, auth.uid(), 'expense.edited', 'shared_expense', p_id, jsonb_build_object('amount_minor', p_amount));
end $$;

create or replace function delete_shared_expense(p_id uuid) returns void
language plpgsql security definer set search_path=public as $$
declare tid uuid; ex shared_expenses; begin
  select trip_id into tid from shared_expenses where id = p_id;
  if tid is null or not is_trip_member(tid) then raise exception 'not found'; end if;
  perform 1 from trips where id = tid for update;
  select * into ex from shared_expenses where id = p_id for update;
  if ex.deleted_at is not null then raise exception 'not found'; end if;
  if auth.uid() <> ex.created_by and not is_trip_admin(tid) then raise exception 'only the creator or an admin may delete'; end if;
  if expense_locked(tid, ex.created_at) then raise exception 'locked: payments were recorded after this expense; add a correcting expense instead'; end if;
  insert into shared_expense_revisions(expense_id, revised_by, action, snapshot)
    values (p_id, auth.uid(), 'deleted', to_jsonb(ex) || jsonb_build_object('splits', (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from shared_expense_splits s where s.expense_id = p_id)));
  update shared_expenses set deleted_at = now(), updated_at = now() where id = p_id;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id,meta) values (tid, auth.uid(), 'expense.deleted', 'shared_expense', p_id, jsonb_build_object('amount_minor', ex.amount_minor)); end $$;

-- 2. Rate limit for wrong invite codes: 10 failures / hour / user. Failures are RECORDED and returned as 'invalid'
--    (raising would roll the counter back and make the limit useless).
create table if not exists join_failures (user_id uuid not null, at timestamptz not null default now());
create index if not exists join_failures_user_id_at_idx on join_failures (user_id, at);
alter table join_failures enable row level security;
revoke all on join_failures from anon, authenticated;
-- (function request_join is defined in a later migration, which is the single authoritative version)

revoke execute on function compute_splits, _check_expense_members, expense_locked, add_shared_expense, edit_shared_expense from public, anon;
revoke execute on function _check_expense_members, expense_locked from authenticated;

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0003_shared_expenses') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
