-- Storage for hotel website photography.
--
-- One PUBLIC bucket for every tenant; isolation is by PATH: an object always
-- lives under `<hotel_id>/<collection>/<file>`, and a member may only write
-- inside their own hotel's folder. Reads are public because these files ARE the
-- public website's images (they are served straight from the CDN URL stored in
-- website_media.url).
--
-- Idempotent: safe to re-run in the Supabase SQL editor.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) The bucket. Public read, 10 MB per file, images only.
-- ─────────────────────────────────────────────────────────────────────────────
-- The storage schema exists only on Supabase; plain PostgreSQL (CI regression
-- database) has no storage.buckets, so the Supabase-specific parts are guarded.
do $guard$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage.buckets not present (not a Supabase database) — bucket skipped';
    return;
  end if;
  execute $sql$
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'website-media',
  'website-media',
  true,
  10485760,
  array['image/jpeg','image/png','image/webp','image/avif','image/svg+xml']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif','image/svg+xml']
  $sql$;
end
$guard$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) Path → tenant. A SECURITY DEFINER helper so a malformed path can never
--    raise (an invalid uuid cast inside a policy would break the request) and so
--    the ownership rule lives in ONE place.
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.owns_website_media_path(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_folder text;
  v_hotel_id uuid;
begin
  v_folder := split_part(coalesce(object_name, ''), '/', 1);
  if v_folder !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;
  v_hotel_id := v_folder::uuid;
  return public.is_hotel_member(v_hotel_id);
end;
$$;

revoke all on function public.owns_website_media_path(text) from public;
grant execute on function public.owns_website_media_path(text) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) Storage policies: members write their own hotel's folder, everyone reads.
-- ─────────────────────────────────────────────────────────────────────────────
do $guard$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage.objects not present (not a Supabase database) — policies skipped';
    return;
  end if;
  execute $sql$drop policy if exists "website media public read" on storage.objects$sql$;
  execute $sql$create policy "website media public read"
  on storage.objects for select
  using (bucket_id = 'website-media')$sql$;
  execute $sql$drop policy if exists "website media member insert" on storage.objects$sql$;
  execute $sql$create policy "website media member insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'website-media' and public.owns_website_media_path(name))$sql$;
  execute $sql$drop policy if exists "website media member update" on storage.objects$sql$;
  execute $sql$create policy "website media member update"
  on storage.objects for update to authenticated
  using (bucket_id = 'website-media' and public.owns_website_media_path(name))
  with check (bucket_id = 'website-media' and public.owns_website_media_path(name))$sql$;
  execute $sql$drop policy if exists "website media member delete" on storage.objects$sql$;
  execute $sql$create policy "website media member delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'website-media' and public.owns_website_media_path(name))$sql$;
end
$guard$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) Remember where an image lives so deleting the row can delete the file too.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.website_media add column if not exists storage_path text;
create index if not exists website_media_storage_path_idx on public.website_media(storage_path);
