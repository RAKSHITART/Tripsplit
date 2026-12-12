-- Minimal emulation of Supabase's auth/storage/roles so migrations + RLS run on plain Postgres. TEST ONLY.
do $$ begin
  if not exists (select from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}');
-- Supabase/PostgREST put the JWT in request.jwt.claims (JSON); the legacy request.jwt.claim.sub is kept for direct-SQL tests.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true),''), nullif(nullif(current_setting('request.jwt.claims', true),'')::jsonb ->> 'sub',''))::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as
$$ select (string_to_array(name,'/'))[1:greatest(array_length(string_to_array(name,'/'),1)-1,0)] $$;
grant usage on schema public, auth, storage to anon, authenticated;
-- Supabase's permissive defaults (what a real project starts with):
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant all on storage.objects to anon, authenticated;
grant execute on function auth.uid(), storage.foldername(text) to anon, authenticated;
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid not null, status text not null);
