-- Order guard: stops with a clear message if the previous migration has not been run.
do $guard$ begin
  if to_regclass('public.app_migrations') is null or not exists (select 1 from public.app_migrations where name = '0003_shared_expenses') then
    raise exception 'Run supabase/migrations/0003_shared_expenses.sql first. Migrations must be run in order (0001, 0002, ...). Each one is safe to repeat.';
  end if; end $guard$;

-- 0004: private expenses hardening. Run AFTER 0001-0003.
-- A private receipt must live under the owner's own folder, so a row can never point at someone else's file
-- (storage policies still enforce access; this makes forged paths impossible to even store).
alter table private_expenses drop constraint if exists pe_receipt_owner;
alter table private_expenses add constraint pe_receipt_owner
  check (receipt_path is null or (receipt_path like owner_id::text || '/%' and receipt_path !~ '(^|/)\.\.(/|$)'));
create index if not exists private_expenses_owner_idx on private_expenses (owner_id, trip_id, spent_at desc);

-- NOTE: table, column and function permissions are granted ONLY in migration 0007 (run it last).

-- Record that this migration has been applied (safe to repeat) and refresh the API schema cache.
insert into public.app_migrations(name) values ('0004_private_expenses') on conflict (name) do update set applied_at = now();
notify pgrst, 'reload schema';
