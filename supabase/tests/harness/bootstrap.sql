-- Minimal Supabase-like environment so the real migrations apply on plain PG.
create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text
);

-- auth.uid() reads the per-session GUC the tests set to simulate a logged-in user.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select from pg_roles where rolname = 'authenticator') then create role authenticator login noinherit; end if;
end $$;

grant anon, authenticated, service_role to authenticator;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant select on auth.users to anon, authenticated, service_role;
-- Emulate Supabase's default TABLE grants (RLS, not missing grants, governs row
-- access). Deliberately NO default privileges on FUNCTIONS: PostgreSQL already
-- grants EXECUTE to PUBLIC on every new function, and the migrations own the real
-- function privilege matrix by revoking PUBLIC and granting only `authenticated`.
-- Adding a blanket function grant here would MASK that matrix.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage. Supabase ships the `storage` schema with the platform, so the website
-- media migration (20260919140000) writes a bucket row and hangs RLS policies on
-- storage.objects. Plain PostgreSQL has neither, which aborted EVERY migration
-- chain here. This is the same trick as the auth stub above: the SMALLEST shape
-- the migrations actually touch — id/name/public/file_size_limit/
-- allowed_mime_types on buckets, bucket_id/name on objects — so the real
-- migration applies unchanged and its policies are genuinely created.
create schema if not exists storage;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid
);

alter table storage.objects enable row level security;

grant usage on schema storage to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
