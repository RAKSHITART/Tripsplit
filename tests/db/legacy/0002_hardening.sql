-- 0002: fixes found by the independent audit (each reproduced by tests/db.test.ts against 0001).

-- 1. Profile row on signup (without it create_trip fails on the FK). Never copies email into display_name.
create function handle_new_user() returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into profiles(id, display_name)
  values (new.id, coalesce(nullif(left(trim(new.raw_user_meta_data->>'display_name'), 80), ''), 'Traveller'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- 2. Least privilege: the default Supabase grants are broader than we want. RLS stays on as a second layer.
revoke all on all tables in schema public from anon, authenticated;
grant select on profiles, trip_members, shared_expenses, shared_expense_splits, settlements, audit_events to authenticated;
grant select (id,name,destination,description,start_date,end_date,currency,created_by,created_at) on trips to authenticated; -- NOT invite_code
grant update (display_name, upi_id) on profiles to authenticated;
grant select, insert, update, delete on private_expenses to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function handle_new_user() from authenticated;

-- 3. Input bounds
alter table trips add constraint trips_currency_fmt check (currency ~ '^[A-Z]{3}$');
alter table shared_expenses add constraint se_len check (char_length(category) <= 40 and (notes is null or char_length(notes) <= 2000));
alter table private_expenses add constraint pe_len check (char_length(title) between 1 and 200 and char_length(category) <= 40 and (notes is null or char_length(notes) <= 2000));

-- 4. Private expenses can only be filed/moved within trips the owner belongs to
drop policy private_update on private_expenses;
create policy private_update on private_expenses for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and is_trip_member(trip_id));

-- 5. Pending/rejected rows visible only to the person and trip admins; admins can see requesters' profiles
drop policy members_read on trip_members;
create policy members_read on trip_members for select using (
  user_id = auth.uid() or (is_trip_member(trip_id) and (status = 'approved' or is_trip_admin(trip_id))));
create function admin_sees_pending(u uuid) returns boolean language sql stable security definer set search_path=public as
$$ select exists (select 1 from trip_members m where m.user_id = u and m.status = 'pending' and is_trip_admin(m.trip_id)) $$;
create policy profiles_admin_pending on profiles for select using (admin_sees_pending(id));

-- 6. Safe uuid cast: a non-uuid folder name must not make storage policies throw for unrelated objects
create function safe_uuid(t text) returns uuid language plpgsql immutable as $$ begin return t::uuid; exception when others then return null; end $$;
drop policy shared_receipts_members on storage.objects;
create policy shared_receipts_members on storage.objects for all
  using (bucket_id = 'shared-receipts' and is_trip_member(safe_uuid((storage.foldername(name))[1])))
  with check (bucket_id = 'shared-receipts' and is_trip_member(safe_uuid((storage.foldername(name))[1])));

-- 7. Invite code: admin-only read
create function get_invite_code(p_trip uuid) returns text language plpgsql security definer set search_path=public as $$
declare c text; begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  select invite_code into c from trips where id = p_trip and invite_active; return c; end $$;

-- 8. request_join returns the REAL status (no fake success for rejected/removed users)
create or replace function request_join(p_code text) returns text language plpgsql security definer set search_path=public as $$
declare t trips; m trip_members; begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  select * into t from trips where invite_code = p_code and invite_active;
  if not found then raise exception 'invalid or revoked invite'; end if;
  select * into m from trip_members where trip_id = t.id and user_id = auth.uid();
  if found then
    if m.status in ('approved','pending') then return m.status; end if;
    if m.status = 'left' then update trip_members set status = 'pending' where trip_id = t.id and user_id = auth.uid(); return 'pending'; end if;
    raise exception 'join request not allowed';
  end if;
  insert into trip_members(trip_id,user_id,status) values (t.id, auth.uid(), 'pending') on conflict do nothing;
  return 'pending'; end $$;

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
create function _exit_check(p_trip uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
declare n bigint; begin
  select net into n from trip_net_internal(p_trip) where user_id = p_user;
  if coalesce(n,0) <> 0 then raise exception 'settle your balance first'; end if;
  if exists (select 1 from settlements where trip_id=p_trip and status='submitted' and p_user in (from_user,to_user)) then
    raise exception 'unconfirmed payments pending'; end if;
  if exists (select 1 from trip_members where trip_id=p_trip and user_id=p_user and role='admin')
     and (select count(*) from trip_members where trip_id=p_trip and role='admin' and status='approved') = 1 then
    raise exception 'last admin cannot leave'; end if; end $$;
create function trip_net_internal(t uuid) returns table(user_id uuid, net bigint) language sql stable security definer set search_path=public as $$
  with ex as (select * from shared_expenses where trip_id=t and deleted_at is null),
  cr as (select payer_id u, amount_minor a from ex union all select from_user, amount_minor from settlements where trip_id=t and status='confirmed'),
  db as (select s.user_id, s.share_minor from shared_expense_splits s join ex on ex.id=s.expense_id union all select to_user, amount_minor from settlements where trip_id=t and status='confirmed'),
  us as (select u from cr union select user_id from db)
  select us.u, coalesce((select sum(a) from cr where cr.u=us.u),0) - coalesce((select sum(share_minor) from db where db.user_id=us.u),0) from us $$;
revoke execute on function _exit_check, trip_net_internal from authenticated;
create function leave_trip(p_trip uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_member(p_trip) then raise exception 'not a trip member'; end if;
  perform 1 from trips where id = p_trip for update;
  perform _exit_check(p_trip, auth.uid());
  update trip_members set status = 'left' where trip_id = p_trip and user_id = auth.uid();
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip, auth.uid(), 'member.left', 'trip_member', auth.uid()); end $$;
create function remove_member(p_trip uuid, p_user uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_trip_admin(p_trip) then raise exception 'admin only'; end if;
  if p_user = auth.uid() then raise exception 'use leave_trip to leave'; end if;
  perform 1 from trips where id = p_trip for update;
  if not exists (select 1 from trip_members where trip_id=p_trip and user_id=p_user and status='approved') then raise exception 'not an approved member'; end if;
  perform _exit_check(p_trip, p_user);
  update trip_members set status = 'removed', decided_by = auth.uid() where trip_id = p_trip and user_id = p_user;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id) values (p_trip, auth.uid(), 'member.removed', 'trip_member', p_user); end $$;

-- 11. Soft-delete a shared expense (creator or admin). Audited. Balances are recomputed from remaining records.
create function delete_shared_expense(p_id uuid) returns void language plpgsql security definer set search_path=public as $$
declare e shared_expenses; begin
  select * into e from shared_expenses where id = p_id for update;
  if not found or not is_trip_member(e.trip_id) or e.deleted_at is not null then raise exception 'not found'; end if;
  if auth.uid() <> e.created_by and not is_trip_admin(e.trip_id) then raise exception 'only the creator or an admin may delete'; end if;
  update shared_expenses set deleted_at = now(), updated_at = now() where id = p_id;
  insert into audit_events(trip_id,actor_id,action,entity,entity_id,meta) values (e.trip_id, auth.uid(), 'expense.deleted', 'shared_expense', p_id, jsonb_build_object('amount_minor', e.amount_minor)); end $$;

grant execute on all functions in schema public to authenticated;
revoke execute on function handle_new_user, _exit_check, trip_net_internal from authenticated;
