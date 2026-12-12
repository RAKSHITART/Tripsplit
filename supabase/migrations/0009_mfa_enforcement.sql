-- 0009: enforce two-step sign-in in the database, not only in the app. Safe to run more than once. Run AFTER 0001-0008.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0008_ocr_quota') then
    raise exception 'Run supabase/migrations/0008_ocr_quota.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- True unless this user has a verified authenticator and the session has not passed the second step.
create or replace function mfa_ok() returns boolean language plpgsql stable security definer set search_path=public as $$
begin
  if auth.uid() is null then return true; end if;   -- signed-out access is already governed by grants and RLS
  if nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal' = 'aal2' then return true; end if;
  return not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
end $$;
-- Runs before EVERY database API request (tables and functions).
create or replace function require_mfa() returns void language plpgsql security definer set search_path=public as $$
begin
  if not mfa_ok() then raise exception 'second sign-in step required' using errcode = '42501'; end if;
end $$;
grant execute on function mfa_ok(), require_mfa() to anon, authenticated;

-- Files do not go through that hook, so they get a restrictive policy (it narrows the existing ones).
drop policy if exists mfa_required on storage.objects;
create policy mfa_required on storage.objects as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.require_mfa';
  end if; end $$;

insert into public.app_migrations(name) values ('0009_mfa_enforcement') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
