-- TripSplit schema. Money = integer minor units (paise). Writes to shared data go ONLY through
-- SECURITY DEFINER functions (no direct insert/update/delete policies) so membership, roles and
-- balances are enforced in the database. Private expenses are owner-only; there is NO admin policy.
create extension if not exists pgcrypto;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  upi_id text check (upi_id is null or upi_id ~ '^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$'),
  created_at timestamptz not null default now());
create table trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  destination text, description text, start_date date, end_date date,
  currency char(3) not null default 'INR',   -- one currency per trip; no conversion (MVP)
  created_by uuid not null references profiles(id),
  invite_code text not null unique default encode(gen_random_bytes(12), 'hex'),
  invite_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date));
create table trip_members (
  trip_id uuid references trips on delete cascade,
  user_id uuid references profiles on delete cascade,
  role text not null default 'member' check (role in ('admin','member')),
  status text not null check (status in ('pending','approved','rejected','removed','left')),
  decided_by uuid references profiles, created_at timestamptz not null default now(),
  primary key (trip_id, user_id));
create index on trip_members (user_id);

create function is_trip_member(t uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from trip_members where trip_id=t and user_id=auth.uid() and status='approved') $$;
create function is_trip_admin(t uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists(select 1 from trip_members where trip_id=t and user_id=auth.uid() and status='approved' and role='admin') $$;
create function shares_trip(u uuid) returns boolean language sql stable security definer set search_path=public as
$$ select u=auth.uid() or exists(select 1 from trip_members a join trip_members b on a.trip_id=b.trip_id
   where a.user_id=auth.uid() and a.status='approved' and b.user_id=u and b.status='approved') $$;

create table shared_expenses (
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
create index on shared_expenses (trip_id, spent_at desc);
create table shared_expense_splits (
  expense_id uuid references shared_expenses on delete cascade,
  user_id uuid references profiles,
  share_minor bigint not null check (share_minor >= 0),
  primary key (expense_id, user_id));
create table private_expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  owner_id uuid not null default auth.uid() references profiles on delete cascade,
  title text not null, amount_minor bigint not null check (amount_minor > 0),
  category text not null default 'other', notes text, receipt_path text,
  spent_at timestamptz not null default now(), created_at timestamptz not null default now());
create index on private_expenses (owner_id, trip_id);
create table settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references trips on delete cascade,
  from_user uuid not null references profiles, to_user uuid not null references profiles,
  amount_minor bigint not null check (amount_minor > 0),
  status text not null default 'submitted' check (status in ('submitted','confirmed','rejected')),
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  recorded_by uuid not null references profiles, confirmed_by uuid references profiles,
  created_at timestamptz not null default now(), confirmed_at timestamptz,
  check (from_user <> to_user), unique (trip_id, from_user, idempotency_key));
create table audit_events (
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

create policy profiles_read on profiles for select using (shares_trip(id));
create policy profiles_insert on profiles for insert with check (id = auth.uid());
create policy profiles_update on profiles for update using (id = auth.uid()) with check (id = auth.uid());
create policy trips_read on trips for select using (is_trip_member(id));   -- pending/rejected: no access
create policy members_read on trip_members for select using (user_id = auth.uid() or is_trip_member(trip_id));
create policy shared_read on shared_expenses for select using (is_trip_member(trip_id));
create policy splits_read on shared_expense_splits for select
  using (exists (select 1 from shared_expenses e where e.id = expense_id and is_trip_member(e.trip_id)));
create policy settlements_read on settlements for select using (is_trip_member(trip_id));
create policy audit_read on audit_events for select using (trip_id is not null and is_trip_member(trip_id));
-- PRIVATE: owner only. No admin/member policy exists, so others cannot read even the row's existence.
create policy private_select on private_expenses for select using (owner_id = auth.uid());
create policy private_insert on private_expenses for insert with check (owner_id = auth.uid() and is_trip_member(trip_id));
create policy private_update on private_expenses for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy private_delete on private_expenses for delete using (owner_id = auth.uid());

-- Atomic trip creation (creator becomes admin)
create function create_trip(p_name text, p_dest text, p_currency text default 'INR') returns uuid
language plpgsql security definer set search_path=public as $$
declare t uuid; begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  insert into trips(name,destination,currency,created_by) values (p_name,p_dest,upper(p_currency),auth.uid()) returning id into t;
  insert into trip_members(trip_id,user_id,role,status,decided_by) values (t,auth.uid(),'admin','approved',auth.uid());
  return t; end $$;
create function request_join(p_code text) returns text language plpgsql security definer set search_path=public as $$
declare t trips; begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  select * into t from trips where invite_code = p_code and invite_active;
  if not found then raise exception 'invalid or revoked invite'; end if;
  insert into trip_members(trip_id,user_id,status) values (t.id,auth.uid(),'pending')
    on conflict (trip_id,user_id) do update set status='pending'
    where trip_members.status in ('left') ;            -- rejected/removed users cannot re-request; approved unchanged
  return t.name; end $$;
create function decide_member(p_trip uuid, p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  update trip_members set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid()
    where trip_id = p_trip and user_id = p_user and status = 'pending';
  if not found then raise exception 'no pending request for this trip'; end if;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip,auth.uid(),
    case when p_approve then 'member.approved' else 'member.rejected' end,'trip_member',p_user); end $$;
create function regenerate_invite(p_trip uuid, p_active boolean default true) returns text
language plpgsql security definer set search_path=public as $$
declare c text; begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  update trips set invite_code = encode(gen_random_bytes(12),'hex'), invite_active = p_active where id=p_trip returning invite_code into c;
  return c; end $$;

-- Shared expense creation: splits arrive precomputed (integer minor units) and are re-validated here.
create function create_shared_expense(p_trip uuid, p_title text, p_amount bigint, p_category text, p_method text,
  p_payer uuid, p_spent_at timestamptz, p_notes text, p_splits jsonb) returns uuid
language plpgsql security definer set search_path=public as $$
declare e uuid; s jsonb; total bigint := 0; begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  if not exists (select 1 from trip_members where trip_id=p_trip and user_id=p_payer and status='approved') then raise exception 'payer not a member'; end if;
  for s in select * from jsonb_array_elements(p_splits) loop
    if not exists (select 1 from trip_members where trip_id=p_trip and user_id=(s->>'user_id')::uuid and status='approved') then raise exception 'participant not a member'; end if;
    total := total + (s->>'share_minor')::bigint; end loop;
  if total <> p_amount then raise exception 'splits must sum to amount'; end if;
  insert into shared_expenses(trip_id,title,amount_minor,category,split_method,payer_id,spent_at,notes,created_by)
    values (p_trip,p_title,p_amount,coalesce(p_category,'other'),p_method,p_payer,coalesce(p_spent_at,now()),p_notes,auth.uid()) returning id into e;
  insert into shared_expense_splits select e,(x->>'user_id')::uuid,(x->>'share_minor')::bigint from jsonb_array_elements(p_splits) x;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip,auth.uid(),'expense.created','shared_expense',e);
  return e; end $$;

-- Authoritative net positions (shared expenses + confirmed [+ pending] settlements). Never client-calculated.
create function trip_net(t uuid, include_pending boolean default false) returns table(user_id uuid, net bigint)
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
create function record_settlement(p_trip uuid, p_to uuid, p_amount bigint, p_key text) returns uuid
language plpgsql security definer set search_path=public as $$
declare sid uuid; owed bigint; due bigint; begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  perform 1 from trips where id=p_trip for update;
  select id into sid from settlements where trip_id=p_trip and from_user=auth.uid() and idempotency_key=p_key;
  if found then return sid; end if;                                  -- repeated request: no double count
  select -net into owed from trip_net(p_trip,true) where user_id=auth.uid();
  select net into due from trip_net(p_trip,true) where user_id=p_to;
  if p_amount <= 0 or p_amount > coalesce(owed,0) or p_amount > coalesce(due,0) then raise exception 'invalid settlement amount'; end if;
  insert into settlements(trip_id,from_user,to_user,amount_minor,idempotency_key,recorded_by)
    values (p_trip,auth.uid(),p_to,p_amount,p_key,auth.uid()) returning id into sid;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip,auth.uid(),'settlement.submitted','settlement',sid);
  return sid; end $$;
create function confirm_settlement(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path=public as $$
declare s settlements; begin
  select * into s from settlements where id=p_id for update;
  if not found or not is_trip_member(s.trip_id) then raise exception 'not found'; end if;
  if auth.uid() <> s.to_user and not is_trip_admin(s.trip_id) then raise exception 'only recipient or admin may confirm'; end if;
  if s.status <> 'submitted' then raise exception 'already decided'; end if;
  update settlements set status = case when p_accept then 'confirmed' else 'rejected' end, confirmed_by=auth.uid(), confirmed_at=now() where id=p_id;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (s.trip_id,auth.uid(),
    case when p_accept then 'settlement.confirmed' else 'settlement.rejected' end,'settlement',p_id); end $$;

revoke all on function create_trip, request_join, decide_member, regenerate_invite, create_shared_expense, trip_net, record_settlement, confirm_settlement from public;
grant execute on function create_trip, request_join, decide_member, regenerate_invite, create_shared_expense, trip_net, record_settlement, confirm_settlement to authenticated;

-- Storage: private receipts are owner-only (path = <uid>/...); shared receipts gated by trip membership (path = <trip_id>/...)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('private-receipts','private-receipts',false,5242880,array['image/jpeg','image/png','image/webp']),
  ('shared-receipts','shared-receipts',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict do nothing;
create policy private_receipts_owner on storage.objects for all
  using (bucket_id='private-receipts' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id='private-receipts' and (storage.foldername(name))[1] = auth.uid()::text);
create policy shared_receipts_members on storage.objects for all
  using (bucket_id='shared-receipts' and is_trip_member(((storage.foldername(name))[1])::uuid))
  with check (bucket_id='shared-receipts' and is_trip_member(((storage.foldername(name))[1])::uuid));
