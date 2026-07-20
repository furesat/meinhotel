-- Reception guest search indexes. The dialog's server search filters with
-- ilike '%q%' across first/last/company name, e-mail and phone inside one
-- hotel. Trigram GIN indexes keep that fast on large guest tables.
--
-- Additive and idempotent. pg_trgm ships with Supabase; on a database where the
-- extension cannot be installed the migration DEGRADES (notice, no indexes)
-- instead of failing — the search itself works without indexes, only slower.
begin;

do $$
begin
  begin
    create extension if not exists pg_trgm;
  exception when others then
    raise notice 'pg_trgm unavailable (%*); guest search stays unindexed.', sqlerrm;
  end;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    execute 'create index if not exists guests_first_name_trgm_idx on public.guests using gin (first_name gin_trgm_ops)';
    execute 'create index if not exists guests_last_name_trgm_idx on public.guests using gin (last_name gin_trgm_ops)';
    execute 'create index if not exists guests_company_name_trgm_idx on public.guests using gin (company_name gin_trgm_ops)';
    execute 'create index if not exists guests_email_trgm_idx on public.guests using gin (email gin_trgm_ops)';
    execute 'create index if not exists guests_phone_trgm_idx on public.guests using gin (phone gin_trgm_ops)';
  end if;
end $$;

commit;
