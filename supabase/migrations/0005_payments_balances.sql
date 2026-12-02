-- Order guard: stops with a clear message if the previous migration has not been run.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0004_private_expenses') then
    raise exception 'Run supabase/migrations/0004_private_expenses.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- 0005: balances, payments (record / confirm / reject / cancel), UPI ID privacy. Run AFTER 0001-0004.

-- 1. Payment record: add 'cancelled' (payer withdraws a pending payment), payment date, method and note.
alter table settlements drop constraint if exists settlements_status_check;
alter table settlements drop constraint if exists settlements_status_check;
alter table settlements add constraint settlements_status_check check (status in ('submitted','confirmed','rejected','cancelled'));
alter table settlements add column if not exists paid_on date not null default current_date,
  add column if not exists method text not null default 'other' check (method in ('upi','cash','other')),
  add column if not exists note text check (note is null or char_length(note) <= 200);
-- Only submitted/confirmed payments reserve balance or lock expenses (existing rules); rejected/cancelled release both.

-- 1b. BUG FIX: the UPI format check created in 0001 used the regex [a-zA-Z0-9.\-_], which PostgreSQL rejects ("invalid regular expression"),
--     so every non-empty UPI ID would have failed. Hyphen moved to the end of the bracket expression.
alter table profiles drop constraint if exists profiles_upi_id_check;
alter table profiles drop constraint if exists profiles_upi_id_check;
alter table profiles add constraint profiles_upi_id_check check (upi_id is null or upi_id ~ '^[a-zA-Z0-9._-]{2,255}@[a-zA-Z]{2,64}$');

-- 2. UPI IDs are NOT readable through general profile reads. Only own (my_profile) or, via payee_upi, by someone who currently owes that person.
revoke select on profiles from authenticated;
create or replace function my_profile() returns table(display_name text, upi_id text) language sql stable security definer set search_path=public as
$$ select p.display_name, p.upi_id from profiles p where p.id = auth.uid() $$;
create or replace function payee_upi(p_trip uuid, p_user uuid) returns text language plpgsql security definer set search_path=public as $$
declare me bigint; them bigint; r text; begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  select net into me from trip_net(p_trip, true) where user_id = auth.uid();
  select net into them from trip_net(p_trip, true) where user_id = p_user;
  if coalesce(me,0) >= 0 or coalesce(them,0) <= 0 then raise exception 'no payment is due to this person'; end if;
  select upi_id into r from profiles where id = p_user; return r; end $$;

-- 3. Authoritative per-member figures (shared expenses + payments only; private expenses are never read here).
create or replace function trip_balances(p_trip uuid) returns table(user_id uuid, display_name text, member_status text, paid bigint, share bigint,
  sent_confirmed bigint, received_confirmed bigint, sent_pending bigint, received_pending bigint)
language sql stable security definer set search_path=public as $$
  with ex as (select id, payer_id, amount_minor from shared_expenses where trip_id = p_trip and deleted_at is null),
  pd as (select payer_id u, sum(amount_minor) a from ex group by 1),
  sh as (select s.user_id u, sum(s.share_minor) a from shared_expense_splits s join ex on ex.id = s.expense_id group by 1),
  se as (select from_user u, sum(amount_minor) filter (where status = 'confirmed') c, sum(amount_minor) filter (where status = 'submitted') p from settlements where trip_id = p_trip group by 1),
  re as (select to_user u, sum(amount_minor) filter (where status = 'confirmed') c, sum(amount_minor) filter (where status = 'submitted') p from settlements where trip_id = p_trip group by 1),
  us as (select u from pd union select u from sh union select u from se union select u from re
         union select m.user_id from trip_members m where m.trip_id = p_trip and m.status = 'approved')
  select us.u, pr.display_name, coalesce(m.status, 'former'), coalesce(pd.a,0)::bigint, coalesce(sh.a,0)::bigint,
         coalesce(se.c,0)::bigint, coalesce(re.c,0)::bigint, coalesce(se.p,0)::bigint, coalesce(re.p,0)::bigint
  from us left join profiles pr on pr.id = us.u left join trip_members m on m.trip_id = p_trip and m.user_id = us.u
  left join pd on pd.u = us.u left join sh on sh.u = us.u left join se on se.u = us.u left join re on re.u = us.u
  where is_trip_member(p_trip) order by pr.display_name, us.u $$;

-- 4. Record a payment (supersedes record_settlement's body; the old 4-argument function stays as a wrapper).
create or replace function record_payment(p_trip uuid, p_to uuid, p_amount bigint, p_key text, p_paid_on date, p_method text, p_note text) returns uuid
language plpgsql security definer set search_path=public as $$
declare sid uuid; owed bigint; due bigint; begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  if p_method is null or p_method not in ('upi','cash','other') then raise exception 'invalid payment method'; end if;
  p_paid_on := coalesce(p_paid_on, current_date);
  if p_paid_on > current_date + 1 or p_paid_on < date '2000-01-01' then raise exception 'invalid payment date'; end if;
  if p_note is not null and char_length(p_note) > 200 then raise exception 'note too long'; end if;
  perform 1 from trips where id = p_trip for update;                 -- serialises with edits, deletes and other payments
  select id into sid from settlements where trip_id = p_trip and from_user = auth.uid() and idempotency_key = p_key;
  if found then return sid; end if;                                  -- repeated submission: same payment, no double count
  select -net into owed from trip_net(p_trip, true) where user_id = auth.uid();
  select net into due from trip_net(p_trip, true) where user_id = p_to;
  if p_amount is null or p_amount <= 0 or p_amount > coalesce(owed,0) or p_amount > coalesce(due,0) then raise exception 'invalid settlement amount'; end if;
  insert into settlements(trip_id,from_user,to_user,amount_minor,idempotency_key,recorded_by,paid_on,method,note)
    values (p_trip, auth.uid(), p_to, p_amount, p_key, auth.uid(), p_paid_on, p_method, nullif(trim(p_note),'')) returning id into sid;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip, auth.uid(), 'settlement.submitted', 'settlement', sid);
  return sid; end $$;
create or replace function record_settlement(p_trip uuid, p_to uuid, p_amount bigint, p_key text) returns uuid
language plpgsql security definer set search_path=public as $$
begin return record_payment(p_trip, p_to, p_amount, p_key, current_date, 'other', null); end $$;

create or replace function cancel_settlement(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare s settlements; begin
  select * into s from settlements where id = p_id for update;
  if not found or auth.uid() <> s.from_user then raise exception 'not found'; end if;
  if s.status <> 'submitted' then raise exception 'already decided'; end if;
  update settlements set status = 'cancelled' where id = p_id;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (s.trip_id, auth.uid(), 'settlement.cancelled', 'settlement', p_id); end $$;

revoke execute on function my_profile, payee_upi, trip_balances, record_payment, cancel_settlement from public, anon;

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0005_payments_balances') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
