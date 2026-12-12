-- Order guard: stops with a clear message if the previous migration has not been run.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0001_init') then
    raise exception 'Run supabase/migrations/0001_init.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- 0002: fixes found by the independent audit (each reproduced by tests/db.test.ts against 0001).

-- 1. Profile row on signup (without it create_trip fails on the FK). Never copies email into display_name.
create or replace function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id, display_name)
  values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 80), ''), 'Traveller'));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- 2. Least privilege: the default Supabase grants are broader than we want. RLS stays on as a second layer.
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon;
revoke execute on function handle_new_user() from authenticated;

-- 3. Input bounds
alter table trips drop constraint if exists trips_currency_fmt;
alter table trips add constraint trips_currency_fmt check (currency ~ '^[A-Z]{3}$');
alter table shared_expenses drop constraint if exists se_len;
alter table shared_expenses add constraint se_len check (char_length(category) <= 40 and (notes is null or char_length(notes) <= 2000));
alter table private_expenses drop constraint if exists pe_len;
alter table private_expenses add constraint pe_len check (char_length(title) between 1 and 200 and char_length(category) <= 40 and (notes is null or char_length(notes) <= 2000));

-- 4. Private expenses can only be filed/moved within trips the owner belongs to
drop policy if exists private_update on private_expenses;
drop policy if exists private_update on private_expenses;
create policy private_update on private_expenses for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and is_trip_member(trip_id));

-- 5. Pending/rejected rows visible only to the person and trip admins; admins can see requesters' profiles
drop policy if exists members_read on trip_members;
drop policy if exists members_read on trip_members;
create policy members_read on trip_members for select using (
  user_id = auth.uid() or (is_trip_member(trip_id) and (status = 'approved' or is_trip_admin(trip_id))));
create or replace function admin_sees_pending(u uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists (select 1 from trip_members m where m.user_id = u and m.status = 'pending' and is_trip_admin(m.trip_id)) $$;
drop policy if exists profiles_admin_pending on profiles;
create policy profiles_admin_pending on profiles for select using (admin_sees_pending(id));

-- 6. Safe uuid cast: a non-uuid folder name must not make storage policies throw for unrelated objects
create or replace function safe_uuid(t text) returns uuid language plpgsql immutable as $$ begin return t::uuid; exception when others then return null; end $$;
-- (storage access policies are defined only in migration 0006)

-- 7. Invite code: admin-only read
-- (function get_invite_code is defined in a later migration, which is the single authoritative version)

-- 8. request_join returns the REAL status (no fake success for rejected/removed users)
-- (function request_join is defined in a later migration, which is the single authoritative version)

-- 9. A payer (even an admin) can never confirm their own payment
create or replace function confirm_settlement(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path=public as $$
declare s settlements; begin
  select * into s from settlements where id = p_id for update;
  if not found or not is_trip_member(s.trip_id) then raise exception 'not found'; end if;
  if not (auth.uid() = s.to_user or (is_trip_admin(s.trip_id) and auth.uid() <> s.from_user)) then raise exception 'not allowed to confirm'; end if;
  if s.status <> 'submitted' then raise exception 'already decided'; end if;
  update settlements set status = case when p_accept then 'confirmed' else 'rejected' end, confirmed_by = auth.uid(), confirmed_at = now() where id = p_id;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (s.trip_id, auth.uid(),
    case when p_accept then 'settlement.confirmed' else 'settlement.rejected' end, 'settlement', p_id); end $$;

-- 10. Leave / remove with safeguards: no outstanding balance or unconfirmed payments, never the last admin
create or replace function _exit_check(p_trip uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
declare n bigint; begin
  select net into n from trip_net_internal(p_trip) where user_id = p_user;
  if coalesce(n,0) <> 0 then raise exception 'settle your balance first'; end if;
  if exists (select 1 from settlements where trip_id=p_trip and status='submitted' and p_user in (from_user,to_user)) then
    raise exception 'unconfirmed payments pending'; end if;
  if exists (select 1 from trip_members where trip_id=p_trip and user_id=p_user and role='admin')
     and (select count(*) from trip_members where trip_id=p_trip and role='admin' and status='approved') = 1 then
    raise exception 'last admin cannot leave'; end if; end $$;
create or replace function trip_net_internal(t uuid) returns table(user_id uuid, net bigint) language sql stable security definer set search_path=public as $$
  with ex as (select * from shared_expenses where trip_id=t and deleted_at is null),
  cr as (select payer_id u, amount_minor a from ex union all select from_user, amount_minor from settlements where trip_id=t and status='confirmed'),
  db as (select s.user_id, s.share_minor from shared_expense_splits s join ex on ex.id=s.expense_id union all select to_user, amount_minor from settlements where trip_id=t and status='confirmed'),
  us as (select u from cr union select user_id from db)
  select us.u, coalesce((select sum(a) from cr where cr.u=us.u),0) - coalesce((select sum(share_minor) from db where db.user_id=us.u),0) from us $$;
revoke execute on function _exit_check, trip_net_internal from authenticated;
create or replace function leave_trip(p_trip uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  perform 1 from trips where id = p_trip for update;
  perform _exit_check(p_trip, auth.uid());
  update trip_members set status = 'left' where trip_id = p_trip and user_id = auth.uid();
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip, auth.uid(), 'member.left', 'trip_member', auth.uid()); end $$;
create or replace function remove_member(p_trip uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  if p_user = auth.uid() then raise exception 'use leave_trip to leave'; end if;
  perform 1 from trips where id = p_trip for update;
  if not exists (select 1 from trip_members where trip_id=p_trip and user_id=p_user and status='approved') then raise exception 'not an approved member'; end if;
  perform _exit_check(p_trip, p_user);
  update trip_members set status = 'removed', decided_by = auth.uid() where trip_id = p_trip and user_id = p_user;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip, auth.uid(), 'member.removed', 'trip_member', p_user); end $$;

-- 11. Soft-delete a shared expense (creator or admin). Audited. Balances are recomputed from remaining records.
-- (function delete_shared_expense is defined in a later migration, which is the single authoritative version)

revoke execute on function handle_new_user, _exit_check, trip_net_internal from authenticated;

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0002_hardening') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
