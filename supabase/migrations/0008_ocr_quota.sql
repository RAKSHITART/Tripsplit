-- 0008: per-user daily cap on paid receipt reading (OCR). Safe to run more than once. Run AFTER 0001-0007.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0007_trip_flow_and_permissions') then
    raise exception 'Run supabase/migrations/0007_trip_flow_and_permissions.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

create table if not exists ocr_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  calls int not null default 0,
  primary key (user_id, day)
);
alter table ocr_usage enable row level security;          -- no policies: users cannot read or reset their own counter
revoke all on table ocr_usage from anon, authenticated;

-- Takes one OCR call from today's (UTC) allowance. Returns false once 30 have been used. The limit lives here so a client cannot choose it.
create or replace function use_ocr_quota() returns boolean language plpgsql security definer set search_path=public as $$
declare n int; d date := (now() at time zone 'utc')::date; begin
  if auth.uid() is null then raise exception 'auth required'; end if;
  insert into ocr_usage as u (user_id, day, calls) values (auth.uid(), d, 1)
    on conflict (user_id, day) do update set calls = u.calls + 1 where u.calls < 30
    returning calls into n;
  return n is not null;
end $$;
revoke execute on function use_ocr_quota() from public, anon;
grant execute on function use_ocr_quota() to authenticated;

insert into public.app_migrations(name) values ('0008_ocr_quota') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
