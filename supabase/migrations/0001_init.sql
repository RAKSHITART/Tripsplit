-- TripSplit migration 0001. Safe to run more than once. Needs no extensions.
create table if not exists public.app_migrations (name text primary key, applied_at timestamptz not null default now());

-- TripSplit schema. Money = integer minor units (paise). Writes to shared data go ONLY through
-- SECURITY DEFINER functions (no direct insert/update/delete policies) so membership, roles and
-- balances are enforced in the database. Private expenses are owner-only; there is NO admin policy.

create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  upi_id text check (upi_id is null or upi_id ~ '^[a-zA-Z0-9._-]{2,255}@[a-zA-Z]{2,64}$'),
  created_at timestamptz not null default now());
create table if not exists trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  destination text, description text, start_date date, end_date date,
  currency char(3) not null default 'INR',   -- one currency per trip; no conversion (MVP)
  created_by uuid not null references profiles(id),
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 24),
  invite_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date));
create table if not exists trip_members (
  trip_id uuid references trips on delete cascade,
  user_id uuid references profiles on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  status text not null check (status in ('pending','approved','rejected','removed','left')),
  decided_by uuid references profiles, created_at timestamptz not null default now(),
  primary key (trip_id, user_id));
create index if not exists trip_members_user_id_idx on trip_members (user_id);

create or replace function is_trip_member(t uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from trip_members where trip_id=t and user_id=auth.uid() and status='approved') $$;
create or replace function is_trip_admin(t uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from trip_members where trip_id=t and user_id=auth.uid() and status='approved' and role='admin') $$;
create or replace function shares_trip(u uuid) returns boolean language sql stable security definer set search_path=public as
$$ select u=auth.uid() or exists(select 1 from trip_members a join trip_members b on a.trip_id=b.trip_id
   where a.user_id=auth.uid() and a.status='approved' and b.user_id=u and b.status='approved') $$;

create table if not exists shared_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  amount_minor bigint not null check (amount_minor > 0),
  category text not null default 'other', notes text, receipt_path text,
  split_method text not null check (split_method in ('equal','exact','percentage','weight')),
  payer_id uuid not null references profiles,
  spent_at timestamptz not null default now(),
  created_by uuid not null references profiles,
  deleted_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists shared_expenses_trip_id_spent_at_idx on shared_expenses (trip_id, spent_at desc);
create table if not exists shared_expense_splits (
  expense_id uuid references shared_expenses on delete cascade,
  user_id uuid references profiles,
  share_minor bigint not null check (share_minor >= 0),
  primary key (expense_id, user_id));
create table if not exists private_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  owner_id uuid not null default auth.uid() references profiles on delete cascade,
  title text not null, amount_minor bigint not null check (amount_minor > 0),
  category text not null default 'other', notes text, receipt_path text,
  spent_at timestamptz not null default now(), created_at timestamptz not null default now());
create index if not exists private_expenses_owner_id_trip_id_idx on private_expenses (owner_id, trip_id);
create table if not exists settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  from_user uuid not null references profiles, to_user uuid not null references profiles,
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'submitted' check (status in ('submitted','confirmed','rejected')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  recorded_by uuid not null references profiles, confirmed_by uuid references profiles,
  created_at timestamptz not null default now(), confirmed_at timestamptz,
  check (from_user <> to_user), unique (trip_id, from_user, idempotency_key));
create table if not exists audit_events (
  id bigint generated always as identity primary key,
  trip_id uuid references trips on delete cascade, actor_id uuid,
  action text not null, entity text not null, entity_id uuid,
  meta jsonb not null default '{}',  -- never put private-expense content here
  at timestamptz not null default now());

-- RLS everywhere
alter table profiles enable row level security;  alter table trips enable row level security;
alter table trip_members enable row level security; alter table shared_expenses enable row level security;
alter table shared_expense_splits enable row level security; alter table private_expenses enable row level security;
alter table settlements enable row level security; alter table audit_events enable row level security;

drop policy if exists profiles_read on profiles;
create policy profiles_read on profiles for select using (shares_trip(id));
drop policy if exists profiles_insert on profiles;
create policy profiles_insert on profiles for insert with check (id = auth.uid());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists trips_read on trips;
create policy trips_read on trips for select using (is_trip_member(id));   -- pending/rejected: no access
-- (policy members_read is defined in a later migration)
drop policy if exists shared_read on shared_expenses;
create policy shared_read on shared_expenses for select using (is_trip_member(trip_id));
drop policy if exists splits_read on shared_expense_splits;
create policy splits_read on shared_expense_splits for select
  using (exists (select 1 from shared_expenses e where e.id = expense_id and is_trip_member(e.trip_id)));
drop policy if exists settlements_read on settlements;
create policy settlements_read on settlements for select using (is_trip_member(trip_id));
drop policy if exists audit_read on audit_events;
create policy audit_read on audit_events for select using (trip_id is not null and is_trip_member(trip_id));
-- PRIVATE: owner only. No admin/member policy exists, so others cannot read even the row's existence.
drop policy if exists private_select on private_expenses;
create policy private_select on private_expenses for select using (owner_id = auth.uid());
drop policy if exists private_insert on private_expenses;
create policy private_insert on private_expenses for insert with check (owner_id = auth.uid() and is_trip_member(trip_id));
-- (policy private_update is defined in a later migration)
drop policy if exists private_delete on private_expenses;
create policy private_delete on private_expenses for delete using (owner_id = auth.uid());

-- Atomic trip creation (creator becomes admin)
-- (function create_trip is defined in a later migration, which is the single authoritative version)
-- (function request_join is defined in a later migration, which is the single authoritative version)
create or replace function decide_member(p_trip uuid, p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  update trip_members set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid()
    where trip_id = p_trip and user_id = p_user and status = 'pending';
  if not found then raise exception 'no pending request for this trip'; end if;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip,auth.uid(),
    case when p_approve then 'member.approved' else 'member.rejected' end,'trip_member',p_user); end $$;
-- (function regenerate_invite is defined in a later migration, which is the single authoritative version)

-- Shared expense creation: splits arrive precomputed (integer minor units) and are re-validated here.
-- (function create_shared_expense is defined in a later migration, which is the single authoritative version)

-- Authoritative net positions (shared expenses + confirmed [+ pending] settlements). Never client-calculated.
create or replace function trip_net(t uuid, include_pending boolean default false) returns table(user_id uuid, net bigint)
language sql stable security definer set search_path=public as $$
  with ex as (select * from shared_expenses where trip_id=t and deleted_at is null),
  cr as (select payer_id u, amount_minor a from ex
         union all select from_user, amount_minor from settlements where trip_id=t and (status='confirmed' or (include_pending and status='submitted'))),
  db as (select s.user_id u, s.share_minor a from shared_expense_splits s join ex on ex.id=s.expense_id
         union all select to_user, amount_minor from settlements where trip_id=t and (status='confirmed' or (include_pending and status='submitted'))),
  us as (select u from cr union select u from db)
  select us.u, coalesce((select sum(a) from cr where cr.u=us.u),0) - coalesce((select sum(a) from db where db.u=us.u),0)
  from us where is_trip_member(t) $$;

-- Record a repayment: row-locks the trip (serialises concurrent calls), idempotent via key, bounded by outstanding debt.
-- (function record_settlement is defined in a later migration, which is the single authoritative version)
-- (function confirm_settlement is defined in a later migration, which is the single authoritative version)


-- Storage: private receipts are owner-only (path = <uid>/...); shared receipts gated by trip membership (path = <trip_id>/...)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('private-receipts','private-receipts',false,5242880,array['image/jpeg','image/png','image/webp']),
  ('shared-receipts','shared-receipts',false,5242880,array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Storage access policies are created in migration 0006 (until then storage is closed: deny by default).

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0001_init') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
