-- Database proof for folio extras on the reservation invoice
-- (20260927120000_invoice_folio_extras.sql): a line may bill exactly one
-- unbilled, non-accommodation folio entry of the same reservation, for exactly
-- its amount, once; deleting (or cancelling) the invoice releases the entry.
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  ua uuid := '11111111-0000-0000-0000-000000000001';
  ra uuid := 'ce111111-0000-0000-0000-000000000001';
  ra2 uuid := 'ce111111-0000-0000-0000-000000000002';
  beer uuid := 'ce222222-0000-0000-0000-000000000001';
  disc uuid := 'ce222222-0000-0000-0000-000000000002';
  room uuid := 'ce222222-0000-0000-0000-000000000003';
  other uuid := 'ce222222-0000-0000-0000-000000000004';
  room_line text := '{"description":"Room","kind":"accommodation","quantity":1,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":10000}';
  inv uuid; caught text; n int;
begin
  -- Trusted backend seed (no JWT subject).
  perform set_config('request.jwt.claim.sub', '', false);
  insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (ra, ha,'a0111111-0000-0000-0000-000000000101','a9111111-0000-0000-0000-000000000001','checked_in','2001-01-01','2001-01-03',1,0,'overnight'),
         (ra2,ha,null,'a9111111-0000-0000-0000-000000000001','confirmed','2001-02-01','2001-02-03',1,0,'overnight');
  insert into public.folio_entries (id,hotel_id,reservation_id,entry_type,description,quantity,unit_price_gross_cents,amount_cents,tax_rate_percent,source)
  values (beer, ha, ra, 'charge','Bier',2,450,900,20,'pos'),
         (disc, ha, ra, 'discount','Kulanz',1,-200,-200,20,'front_desk'),
         (room, ha, ra, 'charge','Nacht',1,10000,10000,10,'accommodation'),
         (other,ha, ra2,'charge','Minibar',1,300,300,20,'front_desk');
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- happy path: room + beer + negative correction on one draft
  inv := (public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR","bill_to_name":"Ada"}'::jsonb,
    ('[' || room_line || ',
      {"description":"Bier","kind":"extra","quantity":2,"unit_price_gross_cents":450,"tax_rate_percent":20,"line_gross_cents":900,"folio_entry_id":"' || beer || '"},
      {"description":"Kulanz","kind":"extra","quantity":1,"unit_price_gross_cents":-200,"tax_rate_percent":20,"line_gross_cents":-200,"folio_entry_id":"' || disc || '"}]')::jsonb,
    'fx-key-0001')->>'invoice_id')::uuid;
  select count(*) into n from public.invoice_items where invoice_id = inv and folio_entry_id in (beer, disc);
  assert n = 2, 'FX1 extras stored with their folio entry';

  -- a second draft cannot take the same entry
  caught := null;
  begin
    perform public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR"}'::jsonb,
      ('[{"description":"Bier","kind":"extra","quantity":2,"unit_price_gross_cents":450,"tax_rate_percent":20,"line_gross_cents":900,"folio_entry_id":"' || beer || '"}]')::jsonb,
      'fx-key-0002');
  exception when sqlstate 'PT409' then caught := sqlerrm; end;
  assert caught = 'invoice_folio_entry_already_billed', 'FX2 double billing rejected: ' || coalesce(caught, 'none');

  -- the amount must be the folio amount
  caught := null;
  begin
    perform public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR"}'::jsonb,
      ('[{"description":"Bier","kind":"extra","quantity":1,"unit_price_gross_cents":100,"tax_rate_percent":20,"line_gross_cents":100,"folio_entry_id":"' || other || '"}]')::jsonb,
      'fx-key-0003');
  exception when check_violation then caught := sqlerrm; end;
  assert caught like '%folio_entry%', 'FX3 foreign reservation / wrong amount rejected: ' || coalesce(caught, 'none');

  -- the accommodation folio twin is never an extra
  caught := null;
  begin
    perform public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR"}'::jsonb,
      ('[{"description":"Nacht","kind":"extra","quantity":1,"unit_price_gross_cents":10000,"tax_rate_percent":10,"line_gross_cents":10000,"folio_entry_id":"' || room || '"}]')::jsonb,
      'fx-key-0004');
  exception when check_violation then caught := sqlerrm; end;
  assert caught like '%folio_entry%', 'FX4 accommodation entry rejected';

  -- a negative line without a folio entry stays forbidden for extras
  caught := null;
  begin
    perform public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR"}'::jsonb,
      '[{"description":"x","kind":"extra","quantity":1,"unit_price_gross_cents":-5,"tax_rate_percent":20}]'::jsonb, 'fx-key-0005');
  exception when check_violation then caught := sqlerrm; end;
  assert caught like '%negative_not_allowed_for_kind%', 'FX5 free negative extra still rejected';

  -- deleting the draft releases the entries
  delete from public.invoices where id = inv;
  inv := (public.create_reservation_invoice_atomic(ha, ra, '{"currency":"EUR"}'::jsonb,
    ('[{"description":"Bier","kind":"extra","quantity":2,"unit_price_gross_cents":450,"tax_rate_percent":20,"line_gross_cents":900,"folio_entry_id":"' || beer || '"}]')::jsonb,
    'fx-key-0006')->>'invoice_id')::uuid;
  assert inv is not null, 'FX6 entry billable again after the draft is gone';

  raise notice 'PASS FX folio extras: bind, no double billing, amount/reservation/accommodation guards, release';
end $$;
