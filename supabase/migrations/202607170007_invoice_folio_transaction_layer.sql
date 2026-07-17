-- Invoice & Folio transaction layer.
--
-- Makes issuance, numbering, snapshots, totals, credit notes, balances and the
-- checkout balance decision transaction-safe, tenant-safe and historically
-- immutable — enforced in PostgreSQL, not in the client. The database is the
-- source of truth: client-supplied totals, balances, numbers, tax and tenant
-- links are never trusted.
--
-- This builds ON TOP of the completed reservation transaction layer (170002-4)
-- and the completed payment/idempotency/fiscalization layer (170005-6). It does
-- NOT modify those functions. It reuses the existing invoicing primitives from
-- 202606200003 (invoice_amount_snapshot, next_invoice_number, the immutability
-- triggers) and hardens issuance/crediting/checkout around them.
--
-- This migration does NOT implement, imply or certify Austrian RKSV/DEP/QR or any
-- legal tax compliance. Tax is a technically-consistent per-rate-group model only.
--
-- Idempotent and transaction-wrapped. It aborts BEFORE adding constraints if it
-- finds financial data that would silently break (listing the offending ids).

begin;

-- ===========================================================================
-- 0. PREFLIGHT INTEGRITY DIAGNOSTICS
-- Financial-data repair must be an intentional operator act, never a migration
-- side effect. Abort with the offending ids if any invariant is already broken.
-- (invoice->reservation, invoice_item->invoice and payment composite tenant FKs
-- are already enforced by 170005; here we check the links this phase adds.)
-- ===========================================================================
do $$
declare v_bad text;
begin
  select string_agg(msg, '; ') into v_bad from (
    -- credit note pointing at an invoice in a different hotel
    select 'credit_note_cross_hotel:' || cn.id::text as msg
    from public.invoices cn join public.invoices orig on orig.id = cn.cancels_invoice_id
    where cn.type = 'credit_note' and cn.cancels_invoice_id is not null and cn.hotel_id <> orig.hotel_id
    union all
    -- credit note whose currency differs from the invoice it cancels
    select 'credit_note_currency_mismatch:' || cn.id::text
    from public.invoices cn join public.invoices orig on orig.id = cn.cancels_invoice_id
    where cn.type = 'credit_note' and cn.cancels_invoice_id is not null and cn.currency <> orig.currency
    union all
    -- more than one credit note fully cancels the same invoice (full-reversal model)
    select 'invoice_over_credited:' || cancels_invoice_id::text
    from public.invoices
    where type = 'credit_note' and cancels_invoice_id is not null
    group by cancels_invoice_id having count(*) > 1
    union all
    -- issued invoice whose stored totals do not match a fresh recompute from items
    select 'issued_total_mismatch:' || i.id::text
    from public.invoices i, lateral public.invoice_amount_snapshot(i.id) s
    where i.status in ('issued', 'cancelled')
      and (i.subtotal_net_cents <> s.subtotal_net_cents
        or i.tax_total_cents <> s.tax_total_cents
        or i.total_gross_cents <> s.total_gross_cents)
    union all
    -- payment linked to an invoice belonging to a different hotel
    select 'payment_invoice_cross_hotel:' || p.id::text
    from public.payments p join public.invoices i on i.id = p.invoice_id
    where p.invoice_id is not null and p.hotel_id <> i.hotel_id
  ) diagnostics;
  if v_bad is not null then
    raise exception 'invoice_folio_integrity_repair_required: %', v_bad using errcode = 'PT450';
  end if;
end $$;

-- ===========================================================================
-- 1. SNAPSHOT + IDEMPOTENCY COLUMNS
-- Issued invoices must render from immutable snapshots, never from mutable live
-- hotel/guest/reservation rows. Drafts keep previewing live data; issuance freezes.
-- ===========================================================================
alter table public.invoices
  -- seller (hotel) snapshot, frozen at issue
  add column if not exists seller_name text,
  add column if not exists seller_legal_name text,
  add column if not exists seller_address text,
  add column if not exists seller_postal_code text,
  add column if not exists seller_city text,
  add column if not exists seller_country text,
  add column if not exists seller_vat_id text,
  add column if not exists seller_iban text,
  add column if not exists seller_bic text,
  add column if not exists seller_email text,
  add column if not exists seller_phone text,
  add column if not exists seller_footer text,
  -- stay snapshot, frozen at issue
  add column if not exists stay_guest_name text,
  add column if not exists stay_check_in date,
  add column if not exists stay_check_out date,
  add column if not exists stay_room_number text,
  add column if not exists stay_reservation_ref text,
  -- issuance idempotency (hotel-scoped key + content fingerprint)
  add column if not exists issue_idempotency_key text,
  add column if not exists issue_request_fingerprint text,
  add column if not exists issued_by uuid references auth.users(id);

-- ===========================================================================
-- 2. TENANT-SAFE CREDIT-NOTE LINK + COVERING INDEXES
-- ===========================================================================
do $$ begin
  -- same-hotel composite FK for the credit-note -> original link (MATCH SIMPLE:
  -- not enforced when cancels_invoice_id is null, i.e. for ordinary invoices).
  if not exists (select 1 from pg_constraint where conname = 'invoices_hotel_cancels_fkey') then
    alter table public.invoices add constraint invoices_hotel_cancels_fkey
      foreign key (hotel_id, cancels_invoice_id) references public.invoices(hotel_id, id);
  end if;
end $$;

-- One full-reversal credit note per issued invoice (also the concurrency guard
-- that makes duplicate crediting collapse to a single row).
create unique index if not exists invoices_one_credit_note_per_original
  on public.invoices (hotel_id, cancels_invoice_id)
  where type = 'credit_note' and cancels_invoice_id is not null;

-- Hotel-scoped issuance idempotency: a key is unique within its hotel.
create unique index if not exists invoices_hotel_issue_key_unique
  on public.invoices (hotel_id, issue_idempotency_key)
  where issue_idempotency_key is not null;

-- Covering indexes for the composite tenant FKs (Supabase advisor: FK columns
-- were unindexed) and the hot invoice/folio join paths.
create index if not exists payments_hotel_invoice_idx on public.payments (hotel_id, invoice_id) where invoice_id is not null;
create index if not exists payments_hotel_reservation_idx on public.payments (hotel_id, reservation_id) where reservation_id is not null;
create index if not exists invoice_items_hotel_invoice_idx on public.invoice_items (hotel_id, invoice_id);
create index if not exists invoices_hotel_reservation_idx on public.invoices (hotel_id, reservation_id) where reservation_id is not null;
create index if not exists invoices_hotel_cancels_idx on public.invoices (hotel_id, cancels_invoice_id) where cancels_invoice_id is not null;
create index if not exists folio_entries_hotel_invoice_idx on public.folio_entries (hotel_id, invoice_id) where invoice_id is not null;
create index if not exists folio_entries_hotel_payment_idx on public.folio_entries (hotel_id, payment_id) where payment_id is not null;

-- ===========================================================================
-- 3. AUTHORITATIVE BALANCE FUNCTIONS
-- One canonical, server-derived balance. Never trust a stored paid/open amount.
-- Full-reversal model: cancelling an issued invoice moves it to 'cancelled'
-- (dropped from receivables) and its credit note (type='credit_note') is never
-- summed as an invoice, so a credited invoice nets to zero automatically.
-- ===========================================================================
create or replace function public.calculate_invoice_balance(p_invoice_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v public.invoices%rowtype;
  v_paid integer; v_credited integer; v_open integer;
begin
  select * into v from public.invoices where id = p_invoice_id;
  if not found then raise exception 'invoice_not_found' using errcode = 'PT404'; end if;
  if not public.is_hotel_member(v.hotel_id) then raise exception 'invoice_forbidden' using errcode = 'PT401'; end if;
  -- net payments recorded directly against this invoice
  select coalesce(sum(case when type = 'charge' then amount_cents else -amount_cents end), 0)
    into v_paid from public.payments where invoice_id = p_invoice_id and hotel_id = v.hotel_id;
  -- issued credit notes that cancel this invoice (gross is stored negative)
  select coalesce(sum(abs(total_gross_cents)), 0)
    into v_credited from public.invoices
    where type = 'credit_note' and cancels_invoice_id = p_invoice_id and status = 'issued';
  if v.type = 'credit_note' then
    v_open := 0; -- a credit note is a correction document, not a receivable
  else
    v_open := v.total_gross_cents - v_paid - v_credited;
  end if;
  return jsonb_build_object(
    'invoice_id', v.id, 'currency', v.currency, 'status', v.status,
    'gross_cents', v.total_gross_cents, 'paid_cents', v_paid,
    'credited_cents', v_credited, 'open_cents', v_open);
end $$;

-- Reservation-level open balance from AUTHORITATIVE accounting documents:
-- issued (non-cancelled) invoices for the reservation, minus net payments
-- attributed to the reservation (directly or through one of its invoices).
create or replace function public.calculate_reservation_balance(p_hotel_id uuid, p_reservation_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_charges integer; v_paid integer; v_open integer;
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'invoice_forbidden' using errcode = 'PT401'; end if;
  select coalesce(sum(total_gross_cents), 0) into v_charges
    from public.invoices
    where hotel_id = p_hotel_id and reservation_id = p_reservation_id
      and type = 'invoice' and status = 'issued';
  select coalesce(sum(case when p.type = 'charge' then p.amount_cents else -p.amount_cents end), 0) into v_paid
    from public.payments p
    where p.hotel_id = p_hotel_id
      and (p.reservation_id = p_reservation_id
        or p.invoice_id in (select id from public.invoices where hotel_id = p_hotel_id and reservation_id = p_reservation_id));
  v_open := v_charges - v_paid;
  return jsonb_build_object('reservation_id', p_reservation_id, 'charges_cents', v_charges, 'paid_cents', v_paid, 'open_cents', v_open);
end $$;

-- ===========================================================================
-- 4. ISSUANCE (snapshots + server totals + gapless number + idempotency)
-- Replaces issue_invoice(uuid). Freezes seller/stay snapshots and the recomputed
-- totals, allocates a gapless per-hotel number, and is idempotent + concurrency
-- safe: two issuances of the same draft serialize on its row FOR UPDATE.
-- ===========================================================================
drop function if exists public.issue_invoice(uuid);
create or replace function public.issue_invoice(p_invoice_id uuid, p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v public.invoices%rowtype;
  v_res record; v_hotel record;
  v_year integer := extract(year from now())::integer;
  v_number text; v_net integer; v_tax integer; v_gross integer;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
  v_fingerprint text;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode = 'PT404'; end if;
  if not public.is_hotel_member(v.hotel_id) then raise exception 'invoice_forbidden' using errcode = 'PT401'; end if;
  if v.type <> 'invoice' then raise exception 'invalid_invoice_state' using errcode = 'PT409', detail = 'not_an_invoice'; end if;

  -- Content fingerprint of what is being issued (items + recipient + currency +
  -- reservation). Same key + same content => idempotent replay; changed => conflict.
  select md5(coalesce(v.reservation_id::text,'') || '|' || coalesce(v.bill_to_name,'') || '|' ||
             coalesce(v.bill_to_address,'') || '|' || coalesce(v.bill_to_tax_id,'') || '|' || v.currency || '|' ||
             coalesce(string_agg(it.kind || ':' || it.quantity || ':' || it.unit_price_gross_cents || ':' ||
                                  it.tax_rate_percent || ':' || it.description, '|' order by it.sort_order, it.id), ''))
    into v_fingerprint
    from public.invoice_items it where it.invoice_id = v.id;

  if v.status <> 'draft' then
    -- Already issued/cancelled: idempotent replay only when the key AND content match.
    if v_key is not null and v.issue_idempotency_key = v_key and v.issue_request_fingerprint = v_fingerprint then
      return jsonb_build_object('invoice_id', v.id, 'invoice_number', v.invoice_number, 'status', v.status,
                                'created', false, 'idempotent_replay', true);
    end if;
    if v_key is not null and v.issue_idempotency_key = v_key then
      raise exception 'invoice_idempotency_conflict' using errcode = 'PT431';
    end if;
    raise exception 'invoice_already_issued' using errcode = 'PT409';
  end if;

  -- A different draft that already consumed this key with different content conflicts.
  if v_key is not null then
    if exists (select 1 from public.invoices where hotel_id = v.hotel_id and issue_idempotency_key = v_key
               and id <> v.id and issue_request_fingerprint is distinct from v_fingerprint) then
      raise exception 'invoice_idempotency_conflict' using errcode = 'PT431';
    end if;
  end if;

  if nullif(btrim(coalesce(v.bill_to_name, '')), '') is null then
    raise exception 'invoice_snapshot_incomplete' using errcode = 'PT422', detail = 'recipient'; end if;

  select * into v_hotel from public.hotels where id = v.hotel_id;
  if v.reservation_id is not null then
    select r.check_in, r.check_out, rm.number as room_number,
           btrim(coalesce(g.company_name, btrim(coalesce(g.first_name,'') || ' ' || coalesce(g.last_name,'')))) as guest_name
      into v_res
      from public.reservations r
      left join public.rooms rm on rm.id = r.room_id
      left join public.guests g on g.id = r.primary_guest_id
      where r.id = v.reservation_id and r.hotel_id = v.hotel_id;
  end if;

  select s.subtotal_net_cents, s.tax_total_cents, s.total_gross_cents
    into v_net, v_tax, v_gross from public.invoice_amount_snapshot(p_invoice_id) s;

  v_number := public.next_invoice_number(v.hotel_id, v_year);

  update public.invoices set
    invoice_number = v_number, status = 'issued', issued_at = now(), issued_by = auth.uid(),
    subtotal_net_cents = v_net, tax_total_cents = v_tax, total_gross_cents = v_gross,
    issue_idempotency_key = v_key, issue_request_fingerprint = v_fingerprint,
    seller_name = v_hotel.name, seller_legal_name = v_hotel.legal_name,
    seller_address = coalesce(v_hotel.legal_address, v_hotel.address_street),
    seller_postal_code = v_hotel.address_zip, seller_city = v_hotel.address_city,
    seller_country = v_hotel.country, seller_vat_id = v_hotel.tax_id,
    seller_iban = v_hotel.iban, seller_bic = v_hotel.bic,
    seller_email = v_hotel.contact_email, seller_phone = v_hotel.contact_phone,
    seller_footer = v_hotel.invoice_footer,
    stay_guest_name = nullif(v_res.guest_name, ''), stay_check_in = v_res.check_in,
    stay_check_out = v_res.check_out, stay_room_number = v_res.room_number,
    stay_reservation_ref = case when v.reservation_id is not null then left(v.reservation_id::text, 8) else null end
  where id = p_invoice_id;

  return jsonb_build_object('invoice_id', v.id, 'invoice_number', v_number, 'status', 'issued',
                            'created', true, 'idempotent_replay', false);
end $$;

-- ===========================================================================
-- 5. CREDIT NOTE (full reversal), idempotent, tenant + currency safe
-- Replaces cancel_invoice(uuid). A credit note is a real accounting document
-- (its own number, reversed items), NOT a negative payment. The original is
-- never edited or deleted — only flipped to 'cancelled' under the immutability
-- bypass GUC. Concurrency: the loser of a race hits the one-credit-note unique
-- index and is reconciled to the winning note.
-- ===========================================================================
drop function if exists public.cancel_invoice(uuid);
create or replace function public.create_credit_note(p_invoice_id uuid, p_idempotency_key text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_orig public.invoices%rowtype; v_existing public.invoices%rowtype;
  v_year integer := extract(year from now())::integer;
  v_number text; v_note_id uuid; v_net integer; v_tax integer; v_gross integer;
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  select * into v_orig from public.invoices where id = p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode = 'PT404'; end if;
  if not public.is_hotel_member(v_orig.hotel_id) then raise exception 'invoice_forbidden' using errcode = 'PT401'; end if;
  if v_orig.type <> 'invoice' then raise exception 'invalid_invoice_state' using errcode = 'PT409', detail = 'not_an_invoice'; end if;

  -- Already credited (or a concurrent winner committed): return that note as an
  -- idempotent replay instead of raising, so a double submit is a no-op.
  select * into v_existing from public.invoices
    where type = 'credit_note' and cancels_invoice_id = p_invoice_id and hotel_id = v_orig.hotel_id;
  if found then
    return jsonb_build_object('credit_note_id', v_existing.id, 'invoice_number', v_existing.invoice_number,
                              'original_invoice_id', p_invoice_id, 'created', false, 'idempotent_replay', true);
  end if;
  if v_orig.status <> 'issued' then raise exception 'invalid_invoice_state' using errcode = 'PT409', detail = v_orig.status; end if;

  v_number := public.next_invoice_number(v_orig.hotel_id, v_year);

  begin
    insert into public.invoices (
      hotel_id, reservation_id, type, cancels_invoice_id, status, invoice_number, issued_at, issued_by,
      bill_to_name, bill_to_address, bill_to_tax_id, currency, notes,
      issue_idempotency_key, issue_request_fingerprint,
      seller_name, seller_legal_name, seller_address, seller_postal_code, seller_city, seller_country,
      seller_vat_id, seller_iban, seller_bic, seller_email, seller_phone, seller_footer,
      stay_guest_name, stay_check_in, stay_check_out, stay_room_number, stay_reservation_ref
    ) values (
      v_orig.hotel_id, v_orig.reservation_id, 'credit_note', v_orig.id, 'issued', v_number, now(), auth.uid(),
      v_orig.bill_to_name, v_orig.bill_to_address, v_orig.bill_to_tax_id, v_orig.currency, v_orig.notes,
      v_key, 'credit:' || v_orig.id::text,
      v_orig.seller_name, v_orig.seller_legal_name, v_orig.seller_address, v_orig.seller_postal_code,
      v_orig.seller_city, v_orig.seller_country, v_orig.seller_vat_id, v_orig.seller_iban, v_orig.seller_bic,
      v_orig.seller_email, v_orig.seller_phone, v_orig.seller_footer,
      v_orig.stay_guest_name, v_orig.stay_check_in, v_orig.stay_check_out, v_orig.stay_room_number, v_orig.stay_reservation_ref
    ) returning id into v_note_id;
  exception when unique_violation then
    -- Concurrent create_credit_note won: reconcile to its note.
    select * into v_existing from public.invoices
      where type = 'credit_note' and cancels_invoice_id = p_invoice_id and hotel_id = v_orig.hotel_id;
    if not found then raise; end if;
    return jsonb_build_object('credit_note_id', v_existing.id, 'invoice_number', v_existing.invoice_number,
                              'original_invoice_id', p_invoice_id, 'created', false, 'idempotent_replay', true);
  end;

  insert into public.invoice_items (invoice_id, hotel_id, description, kind, quantity,
    unit_price_gross_cents, tax_rate_percent, line_gross_cents, sort_order)
  select v_note_id, hotel_id, description, kind, quantity,
         -unit_price_gross_cents, tax_rate_percent, -line_gross_cents, sort_order
  from public.invoice_items where invoice_id = v_orig.id;

  select s.subtotal_net_cents, s.tax_total_cents, s.total_gross_cents
    into v_net, v_tax, v_gross from public.invoice_amount_snapshot(v_note_id) s;
  perform set_config('app.bypass_invoice_immutability', 'on', true);
  update public.invoices set subtotal_net_cents = v_net, tax_total_cents = v_tax, total_gross_cents = v_gross where id = v_note_id;
  update public.invoices set status = 'cancelled' where id = v_orig.id;
  perform set_config('app.bypass_invoice_immutability', 'off', true);

  return jsonb_build_object('credit_note_id', v_note_id, 'invoice_number', v_number,
                            'original_invoice_id', p_invoice_id, 'created', true, 'idempotent_replay', false);
end $$;

-- ===========================================================================
-- 6. CHECKOUT with authoritative balance gate
-- Wraps (does NOT modify) the completed transition_pms_reservation. The balance
-- is computed and the checkout performed inside ONE transaction, serialized by
-- the reservation row lock. Policy comes from the hotel settings; an explicit
-- authorized override may allow a balance-due checkout (pay-later).
-- ===========================================================================
create or replace function public.checkout_reservation(
  p_hotel_id uuid, p_reservation_id uuid, p_allow_balance_due boolean default false
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_res record; v_open integer; v_enforce boolean; v_result jsonb;
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'invoice_forbidden' using errcode = 'PT401'; end if;
  select * into v_res from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'invoice_not_found' using errcode = 'PT404'; end if;

  v_open := (public.calculate_reservation_balance(p_hotel_id, p_reservation_id) ->> 'open_cents')::integer;
  -- Default policy: block checkout while an authoritative balance is still due.
  select coalesce((settings ->> 'checkoutBlockOnBalanceDue'), 'true') <> 'false'
    into v_enforce from public.hotels where id = p_hotel_id;
  if v_enforce and v_open > 0 and not coalesce(p_allow_balance_due, false) then
    raise exception 'checkout_balance_due' using errcode = 'PT443', detail = v_open::text;
  end if;

  -- Delegate the actual state change to the unchanged reservation transition.
  v_result := public.transition_pms_reservation(p_hotel_id, p_reservation_id, 'checked_out', null, null);
  return v_result || jsonb_build_object('open_cents', v_open);
end $$;

-- ===========================================================================
-- 7. PRIVILEGE MATRIX
-- Production advisor: some SECURITY DEFINER invoice functions were reachable by
-- anon and inherited PUBLIC. Revoke EXECUTE from PUBLIC and anon explicitly for
-- every SECURITY DEFINER function here (old signatures were dropped above), then
-- grant only the minimum role. Do not rely solely on internal membership checks.
-- ===========================================================================
-- internal-only helpers (called only by the definer functions above)
revoke all on function public.next_invoice_number(uuid, integer) from public, anon, authenticated;
revoke all on function public.invoice_amount_snapshot(uuid) from public, anon;
grant execute on function public.invoice_amount_snapshot(uuid) to authenticated;

-- authenticated-facing controlled RPCs
revoke all on function public.issue_invoice(uuid, text) from public, anon;
revoke all on function public.create_credit_note(uuid, text) from public, anon;
revoke all on function public.calculate_invoice_balance(uuid) from public, anon;
revoke all on function public.calculate_reservation_balance(uuid, uuid) from public, anon;
revoke all on function public.checkout_reservation(uuid, uuid, boolean) from public, anon;
grant execute on function public.issue_invoice(uuid, text) to authenticated;
grant execute on function public.create_credit_note(uuid, text) to authenticated;
grant execute on function public.calculate_invoice_balance(uuid) to authenticated;
grant execute on function public.calculate_reservation_balance(uuid, uuid) to authenticated;
grant execute on function public.checkout_reservation(uuid, uuid, boolean) to authenticated;

commit;
