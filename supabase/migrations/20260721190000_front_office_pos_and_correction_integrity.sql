-- ═══════════════════════════════════════════════════════════════════════════
-- Front-office POS + correction INTEGRITY corrections
-- ═══════════════════════════════════════════════════════════════════════════
-- Fifth-round follow-up to 20260721180000_front_office_financial_idempotency_
-- corrections.sql. Closes the remaining POS / folio-correction integrity gaps:
--
--   B2. post_pos_product_charges now INDEPENDENTLY validates every raw JSON line
--       (product id present + valid uuid + active in the hotel; quantity finite,
--       > 0 and within a reasonable bound) BEFORE any casting/aggregation. A
--       single invalid line aborts the whole batch — the front office can no
--       longer mint a credit through a negative / zero / malformed quantity.
--       Typed errors: pos_item_invalid / pos_quantity_invalid.
--   B3. Transfers/splits are no longer a one-sided positive correction. A new
--       atomic public.transfer_folio_amount(...) posts TWO linked, append-only
--       entries (source side -amount, destination side +amount) that share one
--       transfer group and net to exactly zero — both commit or neither. The
--       generic create_folio_correction is restricted to true crediting ops
--       (refund/discount); transfer/split are removed from it.
--   B4. create_folio_correction now locks the source entry FOR UPDATE and caps a
--       refund/discount at the source's remaining correctable amount (original −
--       already-credited) → folio_correction_exceeds_remaining. Two concurrent
--       corrections against the same source are serialized by the row lock.
--   B6. pms_guest_in_reservation is an INTERNAL relationship helper: execute is
--       revoked from public/anon/authenticated (service_role kept). The trusted
--       SECURITY DEFINER folio RPCs still reach it via ownership.
--   Capability financial_transaction_hardening bumped v2 → v3 (available only
--   when the paired transfer RPC, the hardened POS/correction bodies, the
--   transfer-group column and the internal-only guest helper all exist);
--   anti-downgrade preserved.
--
-- Additive, transaction-wrapped, idempotent, PG16-safe, upgrade-safe from the
-- current PR #128 chain. Applied MANUALLY in the Supabase SQL editor AFTER
-- 20260721180000. Never applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 0. Prerequisite fail-fast (exact objects from the v2 idempotency migration).
-- ═════════════════════════════════════════════════════════════════════════════
do $$
begin
  if to_regclass('public.financial_txn_idempotency') is null then
    raise exception 'migration_prerequisite_missing: financial_txn_idempotency — apply 20260721180000_front_office_financial_idempotency_corrections.sql first';
  end if;
  if to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is null
     or to_regprocedure('public.pms_txn_idem_complete(uuid, text, text, jsonb, uuid, uuid[])') is null
     or to_regprocedure('public.pms_valid_idem_token(text)') is null then
    raise exception 'migration_prerequisite_missing: idempotency helpers — apply 20260721180000_front_office_financial_idempotency_corrections.sql first';
  end if;
  if to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is null
     or to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is null
     or to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)') is null then
    raise exception 'migration_prerequisite_missing: folio RPCs — apply 20260721180000_front_office_financial_idempotency_corrections.sql first';
  end if;
  if to_regprocedure('public.pms_folio_txn_guard(uuid, uuid, boolean)') is null
     or to_regprocedure('public.enforce_capability_no_downgrade()') is null then
    raise exception 'migration_prerequisite_missing: folio guard / capability trigger — apply 20260721170000 first';
  end if;
end $$;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Transfer-group linkage (additive) — reciprocal legs of one balanced move.
-- ═════════════════════════════════════════════════════════════════════════════
alter table public.folio_entries add column if not exists transfer_group_id uuid;
create index if not exists folio_entries_transfer_group_idx
  on public.folio_entries(hotel_id, transfer_group_id) where transfer_group_id is not null;

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. POS product batch — per-line validation BEFORE casting/aggregation (B2).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.post_pos_product_charges(
  p_hotel_id uuid, p_reservation_id uuid, p_items jsonb, p_source text,
  p_external_ref text, p_posting_date date)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_source text := coalesce(nullif(btrim(p_source),''), 'pos');
  v_key text := btrim(coalesce(p_external_ref, ''));  -- the immutable POS transaction identity
  v_posting date := coalesce(p_posting_date, current_date);
  v_canon jsonb; v_fp text; v_claim jsonb; v_result jsonb;
  v_total integer := 0; v_posted integer := 0; v_ids uuid[] := array[]::uuid[]; v_one uuid;
  r record; v_elem jsonb; v_pid text; v_qraw jsonb; v_qtxt text; v_qty numeric;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='items'; end if;

  -- Independent per-line validation of the RAW items. Each line must be a well-
  -- formed object naming an ACTIVE product in this hotel and carrying a finite,
  -- strictly-positive, reasonably-bounded quantity. A single bad line raises →
  -- the whole batch rolls back (no registry row, no folio entry). Quantities are
  -- never negative/zero, so a POS sale can never post a credit.
  for v_elem in select value from jsonb_array_elements(p_items) loop
    if v_elem is null or jsonb_typeof(v_elem) is distinct from 'object' then
      raise exception 'pos_item_invalid' using errcode='PT422', detail='item_shape'; end if;
    v_pid := v_elem->>'product_id';
    if v_pid is null or v_pid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'pos_item_invalid' using errcode='PT422', detail='product_id'; end if;
    if not exists (select 1 from public.products p
                    where p.id = v_pid::uuid and p.hotel_id = p_hotel_id and coalesce(p.is_active, true)) then
      raise exception 'pos_item_invalid' using errcode='PT422', detail='unknown_product'; end if;
    -- Quantity: absent/JSON-null → default 1 (the external contract's default);
    -- a JSON number is always finite; a string must be a plain unsigned decimal
    -- (rejects "-1", "abc", "", "NaN", "Infinity", "1e3"); no other type allowed.
    v_qraw := v_elem->'quantity';
    if v_qraw is null or jsonb_typeof(v_qraw) = 'null' then
      v_qty := 1;
    elsif jsonb_typeof(v_qraw) = 'number' then
      v_qty := (v_elem->>'quantity')::numeric;
    elsif jsonb_typeof(v_qraw) = 'string' then
      v_qtxt := v_elem->>'quantity';
      if v_qtxt !~ '^[0-9]+(\.[0-9]+)?$' then
        raise exception 'pos_quantity_invalid' using errcode='PT422', detail='quantity_format'; end if;
      v_qty := v_qtxt::numeric;
    else
      raise exception 'pos_quantity_invalid' using errcode='PT422', detail='quantity_type';
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'pos_quantity_invalid' using errcode='PT422', detail='quantity_nonpositive'; end if;
    if v_qty > 100000 then
      raise exception 'pos_quantity_invalid' using errcode='PT422', detail='quantity_excessive'; end if;
  end loop;

  -- Canonical line set: consolidate duplicate product ids, derive price/tax/routing
  -- SERVER-SIDE, sort by product id. All quantities are now validated positive.
  select jsonb_agg(line order by (line->>'product') ) into v_canon
  from (
    select jsonb_build_object(
             'product', p.id, 'quantity', trim_scale(sum(coalesce((elem->>'quantity')::numeric,1))),
             'unit', coalesce(p.price_gross_cents, p.unit_price_gross_cents, 0),
             'tax', trim_scale(coalesce(tr.rate_percent,0)),
             'department', coalesce(p.department_id, rc.department_id), 'revenue', p.revenue_code_id,
             'amount', round(sum(coalesce((elem->>'quantity')::numeric,1)) * coalesce(p.price_gross_cents, p.unit_price_gross_cents, 0)),
             'description', coalesce(nullif(btrim(p.code || ' · ' || p.name),'· '), p.name)
           ) as line
    from jsonb_array_elements(p_items) elem
    join public.products p on p.id = (elem->>'product_id')::uuid and p.hotel_id = p_hotel_id
    left join public.revenue_codes rc on rc.id = p.revenue_code_id
    left join public.tax_rates tr on tr.id = rc.tax_rate_id
    group by p.id, p.price_gross_cents, p.unit_price_gross_cents, tr.rate_percent, p.department_id, rc.department_id, p.revenue_code_id, p.code, p.name
    having sum(coalesce((elem->>'quantity')::numeric,1)) > 0
  ) canon
  where (line->>'amount')::integer <> 0;
  if v_canon is null or jsonb_array_length(v_canon) = 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='nothing_to_charge'; end if;

  v_fp := md5(jsonb_build_object('op','pos_product_charge','hotel',p_hotel_id,'reservation',p_reservation_id,'source',v_source,'posting',v_posting,'lines',v_canon)::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'pos_product_charge', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  for r in select * from jsonb_array_elements(v_canon) as t(line) loop
    insert into public.folio_entries
      (hotel_id, reservation_id, entry_type, description, quantity, unit_price_gross_cents, amount_cents,
       tax_rate_percent, department_id, revenue_code_id, product_id, posting_date, target_window, source, external_ref, created_by)
    values (p_hotel_id, p_reservation_id, 'charge', (r.line->>'description'), (r.line->>'quantity')::numeric,
       (r.line->>'unit')::integer, (r.line->>'amount')::integer, (r.line->>'tax')::numeric,
       nullif(r.line->>'department','')::uuid, nullif(r.line->>'revenue','')::uuid, (r.line->>'product')::uuid,
       v_posting, 'main', v_source, nullif(v_key,''), auth.uid())
    returning id into v_one;
    v_ids := v_ids || v_one;
    v_total := v_total + (r.line->>'amount')::integer; v_posted := v_posted + 1;
  end loop;

  v_result := jsonb_build_object('posted', v_posted, 'total_cents', v_total, 'folio_entry_ids', to_jsonb(v_ids), 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'pos_product_charge', v_key, v_result, v_ids[1], v_ids);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) from public, anon, service_role;
grant execute on function public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Folio correction — crediting ops ONLY + remaining-amount protection (B3/B4).
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.create_folio_correction(
  p_hotel_id uuid, p_reservation_id uuid, p_source_entry_id uuid, p_correction_type text,
  p_amount_cents integer, p_description text, p_posting_date date, p_target_window text,
  p_target_guest_id uuid, p_notes text, p_reason text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_reason text := btrim(coalesce(p_reason,''));
  v_win text := coalesce(nullif(btrim(p_target_window),''),'main');
  v_posting date := coalesce(p_posting_date, current_date);
  v_amount integer; v_fp text; v_claim jsonb; v_result jsonb; v_id uuid; v_src public.folio_entries%rowtype;
  v_already integer; v_remaining integer;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  -- A correction MUST carry an explicit, human-entered reason (no synthesized default).
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'folio_correction_reason_required' using errcode = 'PT400';
  end if;
  -- Corrections are CREDITING operations only. A transfer/split is a separate,
  -- balanced money movement (public.transfer_folio_amount) — never a one-sided
  -- positive correction row here.
  if p_correction_type not in ('refund','discount') then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='correction_type'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_source_invalid' using errcode='PT422', detail='amount'; end if;
  v_amount := -1 * p_amount_cents;  -- a credit is always negative

  if p_source_entry_id is not null then
    -- Lock the source so two concurrent corrections cannot both pass the
    -- remaining-amount check and jointly over-refund the same charge.
    select * into v_src from public.folio_entries
      where id = p_source_entry_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'folio_source_invalid' using errcode='PT404', detail='source_entry'; end if;
    if v_src.reservation_id is distinct from p_reservation_id then
      raise exception 'folio_source_invalid' using errcode='PT409', detail='source_reservation'; end if;
    -- Only a positive charge can be credited; a payment/credit is not correctable.
    if coalesce(v_src.amount_cents, 0) <= 0 then
      raise exception 'folio_source_invalid' using errcode='PT422', detail='source_not_correctable'; end if;
    -- remaining correctable = original positive amount − already-credited (linked
    -- refund/discount) against THIS source entry.
    select coalesce(sum(-e.amount_cents), 0) into v_already
      from public.folio_entries e
      where e.hotel_id = p_hotel_id and e.source_entry_id = p_source_entry_id
        and e.entry_type in ('refund','discount') and e.amount_cents < 0;
    v_remaining := v_src.amount_cents - v_already;
    if p_amount_cents > v_remaining then
      raise exception 'folio_correction_exceeds_remaining' using errcode='PT409', detail = v_remaining::text; end if;
  end if;

  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_target_guest_id);
  if p_target_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_target_guest_id) then
    raise exception 'folio_target_guest_invalid' using errcode = 'PT409';
  end if;

  v_fp := md5(jsonb_build_object(
    'op','folio_correction','hotel',p_hotel_id,'reservation',p_reservation_id,
    'type',p_correction_type,'amount',v_amount,'source_entry',p_source_entry_id,
    'description',nullif(btrim(p_description),''),'posting',v_posting,'window',v_win,
    'target_guest',p_target_guest_id,'reason',v_reason
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'folio_correction', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, notes, audit_note, source, external_ref, created_by)
  values
    (p_hotel_id, p_reservation_id, p_correction_type, p_description, v_amount, p_source_entry_id,
     v_posting, v_win, p_target_guest_id, nullif(btrim(p_notes),''), p_correction_type || ' correction: ' || v_reason,
     'front_desk', 'correction:' || v_key, auth.uid())
  returning id into v_id;
  v_result := jsonb_build_object('folio_entry_id', v_id, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'folio_correction', v_key, v_result, v_id, array[v_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) from public, anon, service_role;
grant execute on function public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Atomic, net-zero folio transfer (B3). Roles: owner/manager/accounting.
-- ═════════════════════════════════════════════════════════════════════════════
-- Moves p_amount_cents from (from_window, from_guest) to (to_window, to_guest) of
-- the SAME reservation by posting two linked, append-only entries that share one
-- transfer group: a source leg (-amount) and a destination leg (+amount). Net
-- balance change is exactly zero; both legs commit or neither does.
create or replace function public.transfer_folio_amount(
  p_hotel_id uuid, p_reservation_id uuid, p_source_entry_id uuid, p_amount_cents integer,
  p_from_window text, p_to_window text, p_from_guest_id uuid, p_to_guest_id uuid,
  p_reason text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_key text := btrim(coalesce(p_idempotency_key,''));
  v_reason text := btrim(coalesce(p_reason,''));
  v_posting date := current_date;
  v_src public.folio_entries%rowtype;
  v_from_win text; v_to_win text;
  v_already integer; v_remaining integer;
  v_group uuid := gen_random_uuid();
  v_fp text; v_claim jsonb; v_result jsonb; v_desc text;
  v_from_id uuid; v_to_id uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'financial_transaction_forbidden' using errcode = '42501';
  end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  if not public.pms_valid_idem_token(v_key) then raise exception 'folio_idempotency_key_required' using errcode = 'PT400'; end if;
  if v_reason is null or length(v_reason) < 3 or length(v_reason) > 500 then
    raise exception 'folio_correction_reason_required' using errcode = 'PT400';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'folio_transfer_invalid' using errcode='PT422', detail='amount'; end if;

  -- Lock the source charge to serialize concurrent transfers out of it.
  select * into v_src from public.folio_entries
    where id = p_source_entry_id and hotel_id = p_hotel_id for update;
  if not found then raise exception 'folio_transfer_invalid' using errcode='PT404', detail='source_entry'; end if;
  if v_src.reservation_id is distinct from p_reservation_id then
    raise exception 'folio_transfer_invalid' using errcode='PT409', detail='source_reservation'; end if;
  if coalesce(v_src.amount_cents, 0) <= 0 then
    raise exception 'folio_transfer_invalid' using errcode='PT422', detail='source_not_transferable'; end if;

  v_from_win := coalesce(nullif(btrim(p_from_window),''), v_src.target_window, 'main');
  v_to_win := coalesce(nullif(btrim(p_to_window),''), 'main');
  -- Source and destination must differ in window OR guest.
  if v_from_win = v_to_win and p_from_guest_id is not distinct from p_to_guest_id then
    raise exception 'folio_transfer_same_target' using errcode='PT409'; end if;

  -- Both guests (when given) must belong to the reservation — same hotel is not enough.
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_from_guest_id);
  perform public.pms_assert_same_hotel(p_hotel_id, 'guests', p_to_guest_id);
  if p_from_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_from_guest_id) then
    raise exception 'folio_transfer_invalid' using errcode='PT409', detail='from_guest'; end if;
  if p_to_guest_id is not null and not public.pms_guest_in_reservation(p_hotel_id, p_reservation_id, p_to_guest_id) then
    raise exception 'folio_transfer_invalid' using errcode='PT409', detail='to_guest'; end if;

  -- remaining transferable = source amount − already transferred OUT of this source.
  select coalesce(sum(-e.amount_cents), 0) into v_already
    from public.folio_entries e
    where e.hotel_id = p_hotel_id and e.source_entry_id = p_source_entry_id
      and e.entry_type = 'transfer' and e.amount_cents < 0;
  v_remaining := v_src.amount_cents - v_already;
  if p_amount_cents > v_remaining then
    raise exception 'folio_transfer_exceeds_remaining' using errcode='PT409', detail = v_remaining::text; end if;

  v_fp := md5(jsonb_build_object(
    'op','folio_transfer','hotel',p_hotel_id,'reservation',p_reservation_id,'source',p_source_entry_id,
    'amount',p_amount_cents,'from_window',v_from_win,'to_window',v_to_win,
    'from_guest',p_from_guest_id,'to_guest',p_to_guest_id,'reason',v_reason
  )::text);
  v_claim := public.pms_txn_idem_claim(p_hotel_id, 'folio_transfer', v_key, v_fp);
  if (v_claim->>'replay')::boolean then return (v_claim->'result') || jsonb_build_object('idempotent_replay', true); end if;

  v_desc := coalesce(nullif(btrim(v_src.description),''), 'Transfer');

  -- Source leg: remove the amount from the source window/guest.
  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, audit_note, source, external_ref, transfer_group_id, created_by)
  values
    (p_hotel_id, p_reservation_id, 'transfer', v_desc, -p_amount_cents, p_source_entry_id,
     v_posting, v_from_win, p_from_guest_id, 'transfer out: ' || v_reason, 'front_desk', 'transfer:' || v_key || ':out', v_group, auth.uid())
  returning id into v_from_id;

  -- Destination leg: add the amount to the destination window/guest.
  insert into public.folio_entries
    (hotel_id, reservation_id, entry_type, description, amount_cents, source_entry_id,
     posting_date, target_window, target_guest_id, audit_note, source, external_ref, transfer_group_id, created_by)
  values
    (p_hotel_id, p_reservation_id, 'transfer', v_desc, p_amount_cents, p_source_entry_id,
     v_posting, v_to_win, p_to_guest_id, 'transfer in: ' || v_reason, 'front_desk', 'transfer:' || v_key || ':in', v_group, auth.uid())
  returning id into v_to_id;

  v_result := jsonb_build_object(
    'transfer_group_id', v_group, 'from_entry_id', v_from_id, 'to_entry_id', v_to_id,
    'amount_cents', p_amount_cents, 'net_cents', 0, 'created', true);
  perform public.pms_txn_idem_complete(p_hotel_id, 'folio_transfer', v_key, v_result, v_from_id, array[v_from_id, v_to_id]);
  return v_result || jsonb_build_object('idempotent_replay', false);
end;
$$;
revoke all on function public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text) from public, anon, service_role;
grant execute on function public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. pms_guest_in_reservation is an INTERNAL relationship helper (B6).
-- ═════════════════════════════════════════════════════════════════════════════
-- Direct probing by an authenticated caller is not a supported operation — the
-- trusted SECURITY DEFINER folio RPCs invoke it via ownership. Revoke execute
-- from every request-facing role; keep service_role for legitimate backend use.
revoke all on function public.pms_guest_in_reservation(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.pms_guest_in_reservation(uuid, uuid, uuid) to service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Capability v3 — available only when the v3 integrity objects all exist.
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.front_office_has_financial_transaction_objects()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select to_regprocedure('public.create_folio_charge(uuid, uuid, text, numeric, integer, numeric, uuid, uuid, uuid, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_product_folio_charge(uuid, uuid, uuid, numeric, date, text, uuid, text, text)') is not null
     and to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is not null
     and to_regprocedure('public.settle_pos_check_room_charge(uuid, uuid, uuid)') is not null
     and to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is not null
     -- v2 idempotency objects (no ::regclass cast — must not ERROR when absent)
     and to_regclass('public.financial_txn_idempotency') is not null
     and exists (select 1 from pg_constraint c join pg_class t on t.oid=c.conrelid where t.relname='financial_txn_idempotency' and c.conname='financial_txn_idempotency_identity')
     and to_regprocedure('public.pms_txn_idem_claim(uuid, text, text, text)') is not null
     and to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)') is not null
     -- v3 integrity objects
     and to_regprocedure('public.transfer_folio_amount(uuid, uuid, uuid, integer, text, text, uuid, uuid, text, text)') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='folio_entries' and column_name='transfer_group_id')
     -- the guest helper is internal-only (authenticated cannot probe it)
     and coalesce(not has_function_privilege('authenticated', to_regprocedure('public.pms_guest_in_reservation(uuid, uuid, uuid)'), 'EXECUTE'), false)
     -- the hardened bodies are actually in place (source-anchored proof)
     and (to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)') is not null
          and pg_get_functiondef(to_regprocedure('public.create_folio_correction(uuid, uuid, uuid, text, integer, text, date, text, uuid, text, text, text)')) like '%folio_correction_exceeds_remaining%')
     and (to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)') is not null
          and pg_get_functiondef(to_regprocedure('public.post_pos_product_charges(uuid, uuid, jsonb, text, text, date)')) like '%pos_quantity_invalid%')
     -- the direct folio/payment INSERT policies must still be GONE (postings are RPC-only)
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='folio_entries' and p.polcmd='a')
     and not exists (select 1 from pg_policy p join pg_class c on c.oid=p.polrelid where c.relname='payments' and p.polcmd='a');
$$;
revoke all on function public.front_office_has_financial_transaction_objects() from public, anon;
grant execute on function public.front_office_has_financial_transaction_objects() to authenticated, service_role;

-- Bump the capability to v3 (monotonic; the anti-downgrade trigger allows 2→3).
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('financial_transaction_hardening', 3, '20260721190000_front_office_pos_and_correction_integrity.sql')
on conflict (capability_key) do update
  set capability_version = greatest(public.application_capabilities.capability_version, excluded.capability_version),
      installed_at = case when excluded.capability_version > public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration = case when excluded.capability_version > public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

commit;
