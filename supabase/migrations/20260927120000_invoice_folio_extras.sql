-- Folio extras on the reservation invoice.
--
-- A reservation invoice only ever contained the accommodation (and Ortstaxe).
-- Everything else the guest consumed and the desk posted to the folio —
-- minibar, restaurant, bar/POS room charges, parking — never reached any
-- invoice, so the guest's Rechnung was incomplete and the canonical balance
-- (issued invoices − payments), which checkout acts on, never included it.
--
-- invoice_items.folio_entry_id records which folio entry a line bills. The
-- invoice RPC accepts it, checks the entry belongs to the same hotel and
-- reservation, is a non-accommodation charge/correction, matches the line
-- amount, and is not already on a draft or issued invoice (row-locked, so two
-- concurrent drafts cannot both take it). A cancelled invoice releases them.
--
-- Idempotent; the function keeps its signature and grants.

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'folio_entries_hotel_id_id_key') then
    alter table public.folio_entries add constraint folio_entries_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

alter table public.invoice_items add column if not exists folio_entry_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'invoice_items_folio_entry_fk') then
    alter table public.invoice_items add constraint invoice_items_folio_entry_fk
      foreign key (hotel_id, folio_entry_id) references public.folio_entries(hotel_id, id);
  end if;
end $$;

create index if not exists invoice_items_folio_entry_idx
  on public.invoice_items (hotel_id, folio_entry_id) where folio_entry_id is not null;

create or replace function public.create_reservation_invoice_atomic(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_header jsonb,
  p_items jsonb,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- Canonical maximum absolute value for a single invoice line, in cents.
  -- Well inside int4 (2147483647) so neither the line nor a plausible invoice
  -- total can overflow the storage type.
  c_max_line   constant numeric := 1000000000;
  c_max_unit   constant numeric := 1000000000;
  c_max_qty    constant numeric := 100000;
  c_max_numlen constant integer := 40;   -- guards absurd JSON numeric literals

  v_invoice_id uuid; v_item jsonb; v_key text; v_raw text;
  v_currency text; v_hotel_currency text;
  v_name text; v_addr text; v_taxid text;
  v_desc text; v_kind text; v_qty numeric; v_unit numeric; v_tax numeric;
  v_sort numeric; v_line numeric; v_submitted numeric; v_idx integer := 0;
  v_claim jsonb; v_fingerprint text;
  v_entry_id uuid; v_entry record; v_entry_ids uuid[] := array[]::uuid[];
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'invoice_draft_forbidden' using errcode = '42501';
  end if;

  -- ── header: strict allow-list, bounded text, no control characters ─────────
  if p_header is null or jsonb_typeof(p_header) <> 'object' then
    raise exception 'invoice_payload_invalid: header' using errcode = '23514';
  end if;
  for v_key in select jsonb_object_keys(p_header) loop
    if v_key not in ('type','currency','bill_to_name','bill_to_address','bill_to_tax_id') then
      raise exception 'invoice_payload_invalid: header unknown_field' using errcode = '23514';
    end if;
  end loop;
  if coalesce(p_header->>'type', 'invoice') <> 'invoice' then
    -- credit notes are produced only by the dedicated credit-note flow
    raise exception 'invoice_payload_invalid: header type' using errcode = '23514';
  end if;
  select h.currency into v_hotel_currency from public.hotels h where h.id = p_hotel_id;
  v_currency := p_header->>'currency';
  if v_currency is null or v_currency !~ '^[A-Z]{3}$' then
    raise exception 'invoice_payload_invalid: header currency' using errcode = '23514';
  end if;
  if v_hotel_currency is not null and v_currency <> v_hotel_currency then
    raise exception 'invoice_payload_invalid: header currency_not_hotel_currency' using errcode = '23514';
  end if;
  v_name  := p_header->>'bill_to_name';
  v_addr  := p_header->>'bill_to_address';
  v_taxid := p_header->>'bill_to_tax_id';
  if v_name is not null and (length(v_name) > 200 or v_name ~ '[\x00-\x1F\x7F]') then
    raise exception 'invoice_payload_invalid: header bill_to_name' using errcode = '23514';
  end if;
  -- an address may legitimately contain newlines/tabs; other control chars are not
  if v_addr is not null and (length(v_addr) > 500 or v_addr ~ '[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]') then
    raise exception 'invoice_payload_invalid: header bill_to_address' using errcode = '23514';
  end if;
  if v_taxid is not null and (length(v_taxid) > 60 or v_taxid ~ '[\x00-\x1F\x7F]') then
    raise exception 'invoice_payload_invalid: header bill_to_tax_id' using errcode = '23514';
  end if;

  if not exists (select 1 from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id) then
    raise exception 'invoice_reservation_invalid' using errcode = '23514';
  end if;

  -- ── items: shape + bounds, all numeric checks BEFORE any narrowing cast ────
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'invoice_payload_invalid: items_required' using errcode = '23514';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'invoice_payload_invalid: too_many_items' using errcode = '23514';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'invoice_payload_invalid: item_% not_an_object', v_idx using errcode = '23514';
    end if;
    for v_key in select jsonb_object_keys(v_item) loop
      if v_key not in ('description','kind','quantity','unit_price_gross_cents','tax_rate_percent','line_gross_cents','sort_order','folio_entry_id') then
        raise exception 'invoice_payload_invalid: item_% unknown_field', v_idx using errcode = '23514';
      end if;
    end loop;

    v_desc := v_item->>'description';
    if v_desc is null or length(btrim(v_desc)) = 0 or length(v_desc) > 500 then
      raise exception 'invoice_payload_invalid: item_% description', v_idx using errcode = '23514';
    end if;
    v_kind := v_item->>'kind';
    if v_kind is null or v_kind not in ('accommodation','food','extra','city_tax') then
      raise exception 'invoice_payload_invalid: item_% kind', v_idx using errcode = '23514';
    end if;

    -- quantity: must be a JSON number, of sane literal length, positive,
    -- bounded and without excessive scale (max 3 decimal places).
    if jsonb_typeof(v_item->'quantity') <> 'number' then
      raise exception 'invoice_payload_invalid: item_% quantity', v_idx using errcode = '23514';
    end if;
    v_raw := v_item->>'quantity';
    if length(v_raw) > c_max_numlen then
      raise exception 'invoice_payload_invalid: item_% quantity_precision', v_idx using errcode = '23514';
    end if;
    v_qty := v_raw::numeric;
    if v_qty <= 0 or v_qty > c_max_qty then
      raise exception 'invoice_payload_invalid: item_% quantity', v_idx using errcode = '23514';
    end if;
    if scale(v_qty) > 3 then
      raise exception 'invoice_payload_invalid: item_% quantity_precision', v_idx using errcode = '23514';
    end if;

    -- unit price: must be a JSON number, an exact integer, and bounded.
    if jsonb_typeof(v_item->'unit_price_gross_cents') <> 'number' then
      raise exception 'invoice_payload_invalid: item_% unit_price', v_idx using errcode = '23514';
    end if;
    v_raw := v_item->>'unit_price_gross_cents';
    if length(v_raw) > c_max_numlen then
      raise exception 'invoice_payload_invalid: item_% unit_price', v_idx using errcode = '23514';
    end if;
    v_unit := v_raw::numeric;
    if v_unit <> trunc(v_unit) or abs(v_unit) > c_max_unit then
      raise exception 'invoice_payload_invalid: item_% unit_price', v_idx using errcode = '23514';
    end if;
    -- negative amounts are the canonical promotion/discount representation and
    -- are confined to accommodation rows.
    -- A line billing a folio entry may be negative: it is the folio's own
    -- correction (discount / refund of a charge) carried onto the invoice.
    if v_unit < 0 and v_kind <> 'accommodation' and not (v_item ? 'folio_entry_id') then
      raise exception 'invoice_payload_invalid: item_% negative_not_allowed_for_kind', v_idx using errcode = '23514';
    end if;

    if jsonb_typeof(v_item->'tax_rate_percent') <> 'number' then
      raise exception 'invoice_payload_invalid: item_% tax_rate', v_idx using errcode = '23514';
    end if;
    v_raw := v_item->>'tax_rate_percent';
    if length(v_raw) > c_max_numlen then
      raise exception 'invoice_payload_invalid: item_% tax_rate', v_idx using errcode = '23514';
    end if;
    v_tax := v_raw::numeric;
    if v_tax < 0 or v_tax > 100 then
      raise exception 'invoice_payload_invalid: item_% tax_rate', v_idx using errcode = '23514';
    end if;

    if v_item ? 'sort_order' then
      if jsonb_typeof(v_item->'sort_order') <> 'number' then
        raise exception 'invoice_payload_invalid: item_% sort_order', v_idx using errcode = '23514';
      end if;
      v_raw := v_item->>'sort_order';
      if length(v_raw) > c_max_numlen then
        raise exception 'invoice_payload_invalid: item_% sort_order', v_idx using errcode = '23514';
      end if;
      v_sort := v_raw::numeric;
      if v_sort <> trunc(v_sort) or v_sort < 0 or v_sort > 10000 then
        raise exception 'invoice_payload_invalid: item_% sort_order', v_idx using errcode = '23514';
      end if;
    else
      v_sort := 0;
    end if;

    -- Canonical line total, computed and RANGE-CHECKED in numeric so the
    -- ::integer narrowing below can never overflow or raise a raw cast error.
    v_line := round(v_qty * v_unit);
    if abs(v_line) > c_max_line then
      raise exception 'invoice_payload_invalid: item_% line_total_out_of_range', v_idx using errcode = '23514';
    end if;
    if v_item ? 'line_gross_cents' then
      if jsonb_typeof(v_item->'line_gross_cents') <> 'number' then
        raise exception 'invoice_payload_invalid: item_% line_total', v_idx using errcode = '23514';
      end if;
      v_raw := v_item->>'line_gross_cents';
      if length(v_raw) > c_max_numlen then
        raise exception 'invoice_payload_invalid: item_% line_total', v_idx using errcode = '23514';
      end if;
      v_submitted := v_raw::numeric;
      if v_submitted <> trunc(v_submitted) then
        raise exception 'invoice_payload_invalid: item_% line_total_not_integer', v_idx using errcode = '23514';
      end if;
      if v_submitted <> v_line then
        raise exception 'invoice_payload_invalid: item_% line_total_mismatch', v_idx using errcode = '23514';
      end if;
    end if;

    -- ── folio extra: the line bills exactly one unbilled folio entry ───────
    if v_item ? 'folio_entry_id' then
      if jsonb_typeof(v_item->'folio_entry_id') <> 'string'
         or (v_item->>'folio_entry_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'invoice_payload_invalid: item_% folio_entry', v_idx using errcode = '23514';
      end if;
      v_entry_id := (v_item->>'folio_entry_id')::uuid;
      if v_entry_id = any(v_entry_ids) then
        raise exception 'invoice_payload_invalid: item_% folio_entry_duplicate', v_idx using errcode = '23514';
      end if;
      v_entry_ids := v_entry_ids || v_entry_id;
      if v_kind not in ('extra','food') then
        raise exception 'invoice_payload_invalid: item_% folio_entry_kind', v_idx using errcode = '23514';
      end if;
      select e.id, e.amount_cents, e.entry_type, e.payment_id, coalesce(e.source, '') as source
        into v_entry
        from public.folio_entries e
       where e.id = v_entry_id and e.hotel_id = p_hotel_id and e.reservation_id = p_reservation_id
       for update;
      if not found
         or v_entry.entry_type not in ('charge','discount','refund')
         or v_entry.payment_id is not null
         or v_entry.source = 'accommodation' then
        raise exception 'invoice_payload_invalid: item_% folio_entry', v_idx using errcode = '23514';
      end if;
      if v_line <> v_entry.amount_cents then
        raise exception 'invoice_payload_invalid: item_% folio_entry_amount', v_idx using errcode = '23514';
      end if;
      -- Already on a live (draft or issued) invoice: billing it again would
      -- charge the guest twice. A cancelled invoice releases its entries.
      if exists (
        select 1 from public.invoice_items it
          join public.invoices i on i.id = it.invoice_id
         where it.hotel_id = p_hotel_id and it.folio_entry_id = v_entry_id
           and i.type = 'invoice' and i.status in ('draft','issued')
      ) then
        raise exception 'invoice_folio_entry_already_billed' using errcode = 'PT409';
      end if;
    end if;
  end loop;

  -- ── operation-level idempotency (canonical financial registry) ─────────────
  v_fingerprint := md5(p_hotel_id::text || '|' || p_reservation_id::text || '|'
                       || coalesce(p_header::text,'') || '|' || coalesce(p_items::text,''));
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'reservation_invoice', p_idempotency_key, v_fingerprint);
  if (v_claim->>'replay')::boolean then
    return jsonb_build_object('invoice_id', (v_claim->'result'->>'invoice_id')::uuid, 'replay', true);
  end if;

  insert into public.invoices (hotel_id, reservation_id, type, status, currency, bill_to_name, bill_to_address, bill_to_tax_id)
  values (p_hotel_id, p_reservation_id, 'invoice', 'draft', v_currency, nullif(v_name,''), v_addr, v_taxid)
  returning id into v_invoice_id;

  v_idx := 0;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    v_qty  := (v_item->>'quantity')::numeric;
    v_unit := (v_item->>'unit_price_gross_cents')::numeric;
    v_tax  := (v_item->>'tax_rate_percent')::numeric;
    v_sort := coalesce((v_item->>'sort_order')::numeric, 0);
    v_line := round(v_qty * v_unit);
    insert into public.invoice_items (
      invoice_id, hotel_id, description, kind, quantity,
      unit_price_gross_cents, tax_rate_percent, line_gross_cents, sort_order, folio_entry_id)
    values (
      v_invoice_id, p_hotel_id, v_item->>'description', v_item->>'kind', v_qty,
      v_unit::integer, v_tax, v_line::integer, v_sort::integer,
      nullif(v_item->>'folio_entry_id', '')::uuid);
  end loop;

  perform public.pms_txn_idem_complete(
    p_hotel_id, 'reservation_invoice', p_idempotency_key,
    jsonb_build_object('invoice_id', v_invoice_id), v_invoice_id, null);
  return jsonb_build_object('invoice_id', v_invoice_id, 'replay', false);
end $$;
-- Like the audit helper, this gates on has_hotel_role() → auth.uid(), so a bare
-- service-role caller could never satisfy it. Only `authenticated` is granted;
-- advertising service_role would promise a path that always fails.
revoke all on function public.create_reservation_invoice_atomic(uuid,uuid,jsonb,jsonb,text) from public, anon, service_role;
grant execute on function public.create_reservation_invoice_atomic(uuid,uuid,jsonb,jsonb,text) to authenticated;

-- ── Draft invoices could not be deleted ────────────────────────────────────
-- "Delete draft" failed with invoice_item_forbidden for every draft that had
-- lines (i.e. all of them): the FK cascade deletes the lines after the invoice
-- row, and the line trigger then found no parent. Same function otherwise.
create or replace function public.enforce_invoice_item_role()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_hotel uuid := coalesce(NEW.hotel_id, OLD.hotel_id);
  v_inv_id uuid := coalesce(NEW.invoice_id, OLD.invoice_id);
  v_inv public.invoices%rowtype;
  v_credit boolean := coalesce(current_setting('app.credit_note_via_rpc', true), '') = 'on';
  v_bypass boolean := coalesce(current_setting('app.bypass_invoice_immutability', true), '') = 'on';
begin
  if v_uid is null then return coalesce(NEW, OLD); end if;
  if not public.has_hotel_role(v_hotel, array['owner','manager','front_office','accounting']) then
    raise exception 'invoice_item_forbidden' using errcode = '42501';
  end if;
  select * into v_inv from public.invoices where id = v_inv_id;
  -- Deleting a draft invoice cascades to its lines AFTER the invoice row is
  -- gone; the parent delete was already authorised by the invoice's own
  -- guards, so the cascaded line delete must not be refused as 'no_parent'.
  if not found and TG_OP = 'DELETE' then return OLD; end if;
  if not found then raise exception 'invoice_item_forbidden' using errcode = '42501', detail='no_parent'; end if;
  if v_inv.hotel_id is distinct from v_hotel then
    raise exception 'invoice_item_forbidden' using errcode = '42501', detail='cross_hotel'; end if;
  -- Parent must be draft for direct edits; issued-parent item writes are allowed
  -- only inside create_credit_note (marker) — never a browser write.
  if v_inv.status is distinct from 'draft' and not (v_credit or v_bypass) then
    raise exception 'invoice_item_forbidden' using errcode = '42501', detail='parent_not_draft';
  end if;
  if TG_OP in ('INSERT','UPDATE') then
    if NEW.quantity is null or NEW.quantity <= 0 then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='quantity'; end if;
    if NEW.unit_price_gross_cents is null or NEW.line_gross_cents is null then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='amount'; end if;
    if NEW.tax_rate_percent is null or NEW.tax_rate_percent < 0 then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='tax'; end if;
    if nullif(btrim(coalesce(NEW.kind,'')),'') is null then
      raise exception 'invoice_item_forbidden' using errcode='42501', detail='kind'; end if;
  end if;
  return coalesce(NEW, OLD);
end;
$function$;
