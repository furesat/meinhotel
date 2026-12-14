-- Restrict currency writes to hotel management while preserving staff reads.
begin;
drop policy if exists "hotel members manage currencies" on public.currencies;
-- The release ledger is recorded after an explicit transaction; safe replay
-- is required if the database commit succeeds but ledger recording fails.
drop policy if exists currencies_select_member on public.currencies;
drop policy if exists currencies_insert_mgr on public.currencies;
drop policy if exists currencies_update_mgr on public.currencies;
drop policy if exists currencies_delete_mgr on public.currencies;
create policy currencies_select_member on public.currencies for select to authenticated
  using (public.is_hotel_member(hotel_id));
create policy currencies_insert_mgr on public.currencies for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy currencies_update_mgr on public.currencies for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy currencies_delete_mgr on public.currencies for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']) and not is_default);

-- SECURITY INVOKER: normal RLS is still enforced. Concurrent switches for a
-- hotel serialize on one transaction-scoped lock. A failed target rolls back.
create or replace function public.set_default_hotel_currency(p_hotel_id uuid, p_currency_id uuid)
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.has_hotel_role(p_hotel_id, array['owner','manager']), false) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_hotel_id::text, 601214));
  perform 1 from public.currencies where hotel_id = p_hotel_id and id = p_currency_id for update;
  if not found then raise exception 'currency_not_found' using errcode = 'P0002'; end if;
  update public.currencies set is_default = false where hotel_id = p_hotel_id and is_default and id <> p_currency_id;
  update public.currencies set is_default = true, exchange_rate = 1 where hotel_id = p_hotel_id and id = p_currency_id;
  if not found then raise exception 'currency_not_found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.set_default_hotel_currency(uuid, uuid) from public, anon;
grant execute on function public.set_default_hotel_currency(uuid, uuid) to authenticated;
commit;
