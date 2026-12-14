-- Database proof for the invoice & folio transaction layer (202607170007).
-- Runs after the clean-database harness seed. Every business rejection is
-- asserted on BOTH its SQLSTATE and its stable machine token.
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  ua uuid := '11111111-0000-0000-0000-000000000001';
  ub uuid := '22222222-0000-0000-0000-000000000002';
  ra uuid := 'ca111111-0000-0000-0000-000000000001';
  rb uuid := 'cb111111-0000-0000-0000-000000000001';
  inv uuid; inv2 uuid; invb uuid; note_id uuid; r jsonb; bal jsonb; caught boolean; msg text; n int;
  v_num_a text; v_num_b text; v_net int; v_tax int; v_gross int;
  std_inv uuid; std_inv2 uuid; noninv uuid; legacy_inv uuid; credit_orig uuid; next_inv uuid;
  seq_before int; seq_after int; detail_txt text; v_open_bal int;
  fk_res_a uuid; fk_res_b uuid; fk_inv_a uuid; fk_inv_b uuid; fk_pay_a uuid; fk_pay_b uuid; fe uuid; fe2 uuid; v_hotel uuid; v_link uuid;
  rrec record; orow record; v_uid uuid; ovr_res uuid; ovr_inv uuid; v_bal int; v_audit int; v_status text; any_ovr_res uuid;
  miss_res uuid; miss_inv uuid; blk_res uuid; blk_inv uuid; roll_res uuid; roll_inv uuid;
begin
  perform set_config('request.jwt.claim.sub', ua::text, false);
  update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_zip='1010', address_city='Wien', country='AT', tax_id='ATU1', iban='AT61', currency='EUR' where id=ha;
  update public.hotels set legal_name='B GmbH', legal_address='Haupt 2', address_zip='8010', address_city='Graz', country='AT', tax_id='ATU2', currency='EUR' where id=hb;
  -- Seed the cross-hotel reservations as the TRUSTED BACKEND (no JWT subject):
  -- post-hardening the reservation-create trigger enforces the caller's role in
  -- EVERY path keyed on auth.uid(), and hotel A's owner is not a member of hotel
  -- B. Restore the hotel-A owner subject immediately afterwards.
  perform set_config('request.jwt.claim.sub', '', false);
  insert into public.reservations (id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (ra,ha,'a0111111-0000-0000-0000-000000000101','a9111111-0000-0000-0000-000000000001','checked_in','2030-01-01','2030-01-03',1,0,'overnight'),
         (rb,hb,'b0111111-0000-0000-0000-000000000201','b9111111-0000-0000-0000-000000000001','checked_in','2030-01-01','2030-01-03',1,0,'overnight');
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- ============ Draft creation, server-derived totals, multi-rate tax ============
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name,subtotal_net_cents,tax_total_cents,total_gross_cents)
  values (gen_random_uuid(),ha,ra,'invoice','draft','EUR','Ada Lovelace', 999999, 999999, 999999) returning id into inv;  -- garbage client totals
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (inv,ha,'Room','accommodation',2,11000,10,22000,0),   -- 22000 gross @10%
         (inv,ha,'Minibar','extra',1,1200,20,1200,1);          -- 1200 gross @20%

  -- Issue: server RECOMPUTES totals from items, ignoring the garbage client values.
  r := public.issue_invoice(inv,'issue-key-1');
  if r->>'invoice_number' !~ '^[0-9]{4}-[0-9]{4}$' then raise exception 'invoice number format wrong: %', r->>'invoice_number'; end if;
  select subtotal_net_cents,tax_total_cents,total_gross_cents into v_net,v_tax,v_gross from public.invoices where id=inv;
  -- gross 23200; net = round(22000/1.1)+round(1200/1.2)=20000+1000=21000; tax=2200
  if v_gross<>23200 or v_net<>21000 or v_tax<>2200 then raise exception 'server totals wrong net=% tax=% gross=%', v_net,v_tax,v_gross; end if;

  -- Seller + stay snapshots frozen from live rows at issue.
  if (select seller_legal_name from public.invoices where id=inv) <> 'A GmbH'
     or (select seller_vat_id from public.invoices where id=inv) <> 'ATU1'
     or (select stay_guest_name from public.invoices where id=inv) <> 'Ada Lovelace'
     or (select stay_room_number from public.invoices where id=inv) <> '101' then raise exception 'snapshot not frozen'; end if;

  -- Snapshot does NOT change when the live hotel/guest later change.
  update public.hotels set legal_name='RENAMED', tax_id='CHANGED' where id=ha;
  update public.guests set last_name='CHANGED' where id='a9111111-0000-0000-0000-000000000001';
  if (select seller_legal_name from public.invoices where id=inv) <> 'A GmbH'
     or (select stay_guest_name from public.invoices where id=inv) <> 'Ada Lovelace' then raise exception 'snapshot changed retroactively'; end if;
  update public.hotels set legal_name='A GmbH', tax_id='ATU1' where id=ha;  -- restore for later

  -- ============ Issuance idempotency ============
  r := public.issue_invoice(inv,'issue-key-1');   -- same key + same content
  if (r->>'idempotent_replay')::boolean is not true or (r->>'created')::boolean is not false then raise exception 'issue replay failed'; end if;
  -- same key on a different draft with different content -> conflict
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,ra,'invoice','draft','EUR','Ada') returning id into inv2;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (inv2,ha,'X','extra',1,500,20,500,0);
  caught:=false; begin perform public.issue_invoice(inv2,'issue-key-1'); exception when sqlstate 'PT431' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg<>'invoice_idempotency_conflict' then raise exception 'issue conflict not rejected (%)', msg; end if;

  -- ============ Numbering scoped per hotel ============
  perform set_config('request.jwt.claim.sub', ub::text, false);
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),hb,rb,'invoice','draft','EUR','Grace') returning id into invb;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (invb,hb,'Room','accommodation',2,10000,10,20000,0);
  r := public.issue_invoice(invb,'hb-key');
  v_num_b := r->>'invoice_number';
  select invoice_number into v_num_a from public.invoices where id=inv;
  if v_num_a <> v_num_b then raise exception 'per-hotel numbering not independent (% vs %)', v_num_a, v_num_b; end if;  -- both 2026-0001
  perform set_config('request.jwt.claim.sub', ua::text, false);

  raise notice 'I1 issuance: server totals, snapshots frozen, idempotency, per-hotel numbering';

  -- ============ Balance: charge lowers, refund raises, unrelated ignored ============
  bal := public.calculate_invoice_balance(inv);
  if (bal->>'open_cents')::int <> 23200 then raise exception 'initial open balance wrong'; end if;
  perform public.create_pms_payment(ha,ra,inv,'charge','card',20000,'','', 'pay-a');
  if (public.calculate_invoice_balance(inv)->>'open_cents')::int <> 3200 then raise exception 'charge did not lower balance'; end if;
  perform public.create_pms_payment(ha,ra,inv,'refund','card',5000,'','', 'ref-a');
  if (public.calculate_invoice_balance(inv)->>'open_cents')::int <> 8200 then raise exception 'refund did not raise balance'; end if;
  -- a payment on an UNRELATED invoice does not touch this one
  perform public.create_pms_payment(ha,ra,inv2,'charge','card',999,'','', 'pay-other');
  if (public.calculate_invoice_balance(inv)->>'open_cents')::int <> 8200 then raise exception 'unrelated payment affected balance'; end if;

  -- ============ Checkout balance gate ============
  -- The rejection DETAIL must equal the authoritative open balance (the same value
  -- the RPC computes), not a client-supplied or stale figure.
  v_open_bal := (public.calculate_reservation_balance(ha,ra)->>'open_cents')::int;
  caught:=false; begin perform public.checkout_reservation(ha,ra,false,null); exception when sqlstate 'PT443' then caught:=true; msg:=sqlerrm; get stacked diagnostics detail_txt = pg_exception_detail; end;
  if not caught or msg<>'checkout_balance_due' then raise exception 'positive-balance checkout not blocked (%)', msg; end if;
  if detail_txt <> v_open_bal::text then raise exception 'checkout detail % <> authoritative open balance %', detail_txt, v_open_bal; end if;
  -- authorized override lets a balance-due checkout through
  if public.checkout_reservation(ha,ra,true,'approved')->>'status' <> 'checked_out' then raise exception 'override checkout failed'; end if;

  raise notice 'I2 balances: charge/refund/unrelated, checkout gate + override';

  -- ============ Credit note (full reversal), immutability, idempotency ============
  note_id := (public.create_credit_note(inv,'credit-1')->>'credit_note_id')::uuid;
  -- credit note totals reverse the original exactly
  if (select total_gross_cents from public.invoices where id=note_id) <> -23200
     or (select tax_total_cents from public.invoices where id=note_id) <> -2200 then raise exception 'credit note did not reverse totals'; end if;
  -- original preserved but marked cancelled; its items unchanged
  if (select status from public.invoices where id=inv) <> 'cancelled' then raise exception 'original not cancelled'; end if;
  if (select count(*) from public.invoice_items where invoice_id=inv) <> 2 then raise exception 'original items altered'; end if;
  -- idempotent replay: same original returns the same note
  r := public.create_credit_note(inv,'credit-1');
  if (r->>'credit_note_id')::uuid <> note_id or (r->>'idempotent_replay')::boolean is not true then raise exception 'credit replay failed'; end if;
  -- reservation balance drops the cancelled invoice from receivables (inv2 is
  -- still a draft, so the only issued invoice — now cancelled — leaves charges 0)
  if (public.calculate_reservation_balance(ha,ra)->>'charges_cents')::int <> 0 then raise exception 'cancelled invoice still a receivable'; end if;

  raise notice 'I3 credit note: full reversal, original immutable+preserved, idempotent replay';

  -- ============ Tenant integrity (direct-write attempts) ============
  -- Cross-hotel direct invoice-item insert is rejected. Post-hardening the
  -- invoice-item role trigger (keyed on auth.uid()) fires FIRST — hotel A's
  -- owner is not a member of hotel B — so the write is refused with
  -- invoice_item_forbidden (42501) even before the composite FK would fire.
  caught:=false; begin insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
    values (inv2,hb,'x','extra',1,1,0,1,0); exception when foreign_key_violation or sqlstate '42501' then caught:=true; end;
  if not caught then raise exception 'cross-hotel invoice item accepted'; end if;
  caught:=false; begin insert into public.invoices (hotel_id,reservation_id,type,status,currency,bill_to_name)
    values (ha,rb,'invoice','draft','EUR','x'); exception when foreign_key_violation then caught:=true; end;
  if not caught then raise exception 'cross-hotel reservation link accepted'; end if;
  -- cross-hotel payment allocation via the RPC -> not found (never leaks a foreign invoice)
  caught:=false; begin perform public.create_pms_payment(ha,ra,invb,'charge','card',1,'','', 'x-pay'); exception when sqlstate 'PT404' then caught:=true; end;
  if not caught then raise exception 'cross-hotel payment allocation accepted'; end if;

  raise notice 'I4 tenant integrity: cross-hotel item/reservation/payment all rejected';

  -- ============ Authorization / privilege matrix ============
  -- controlled RPC works as an authenticated member
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,ra,'invoice','draft','EUR','Ada') returning id into inv2;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (inv2,ha,'Room','accommodation',1,5000,10,5000,0);
  set local role authenticated; perform public.issue_invoice(inv2,'auth-key'); reset role;
  if (select status from public.invoices where id=inv2) <> 'issued' then raise exception 'authenticated RPC issuance failed'; end if;

  -- authenticated cannot directly mutate an ISSUED invoice, its number, or its items, nor delete it
  caught:=false; begin set local role authenticated; update public.invoices set total_gross_cents=1 where id=inv2; exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated issued-invoice update allowed'; end if;
  caught:=false; begin set local role authenticated; update public.invoices set invoice_number='9999-9999' where id=inv2; exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated invoice-number mutation allowed'; end if;
  caught:=false; begin set local role authenticated; update public.invoice_items set unit_price_gross_cents=1 where invoice_id=inv2; exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated issued-item update allowed'; end if;
  caught:=false; begin set local role authenticated; delete from public.invoices where id=inv2; exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated issued-invoice delete allowed'; end if;
  -- issued invoice cannot be flipped back to draft
  caught:=false; begin set local role authenticated; update public.invoices set status='draft' where id=inv2; exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'issued invoice reverted to draft'; end if;

  -- anon and service_role cannot execute the issuance RPC (only authenticated may)
  caught:=false; begin set local role anon; perform public.issue_invoice(inv2,'k'); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'anon executed issue_invoice'; end if;
  caught:=false; begin set local role service_role; perform public.issue_invoice(inv2,'k'); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'service_role executed issue_invoice (ordinary creation must not use service role)'; end if;

  raise notice 'I5 authorization: RPC allowed for member; issued rows immutable; anon+service_role denied';

  -- ============ Credit-note idempotency, legacy snapshot, standalone + non-invoice ============
  -- Each scenario below owns its invoice ids and idempotency keys; nothing is shared
  -- by accident, so a fixture from one assertion can never satisfy another.

  -- (5) A STANDALONE invoice (reservation_id null) issues and replays; the stay
  -- snapshot columns stay null (no uninitialized-record access).
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'invoice','draft','EUR','Standalone Ltd') returning id into std_inv;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (std_inv,ha,'Consulting','extra',1,12000,20,12000,0);
  r := public.issue_invoice(std_inv,'std-key');
  if (r->>'created')::boolean is not true or (r->>'invoice_number') !~ '^[0-9]{4}-[0-9]{4}$' then raise exception 'standalone issuance failed (%)', r; end if;
  if (select coalesce(stay_guest_name,'')||coalesce(stay_room_number,'')||coalesce(stay_reservation_ref,'') from public.invoices where id=std_inv) <> ''
     or (select stay_check_in from public.invoices where id=std_inv) is not null then raise exception 'standalone stay snapshot not null'; end if;
  r := public.issue_invoice(std_inv,'std-key');   -- exact replay
  if (r->>'idempotent_replay')::boolean is not true or (r->>'created')::boolean is not false then raise exception 'standalone replay failed'; end if;

  -- (6) A DRAFT credit note is not an invoice; issuing it is rejected with an explicit
  -- not_an_invoice detail. It is linked to an ISOLATED standalone invoice and removed
  -- immediately, so it can never later be mistaken for a real credit note of `inv`.
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'invoice','draft','EUR','Isolated Ltd') returning id into std_inv2;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (std_inv2,ha,'Isolated','extra',1,5000,20,5000,0);
  perform public.issue_invoice(std_inv2,'isolated-key');
  -- Synthetic credit_note fixture: a direct credit-note INSERT is now blocked
  -- (credit_note_rpc_required) unless it comes through create_credit_note, so
  -- seed this throwaway row as the TRUSTED BACKEND (no JWT subject), then restore
  -- the acting member. It is deleted immediately below.
  perform set_config('request.jwt.claim.sub','',false);
  insert into public.invoices (id,hotel_id,reservation_id,type,cancels_invoice_id,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'credit_note',std_inv2,'draft','EUR','Isolated Ltd') returning id into noninv;
  perform set_config('request.jwt.claim.sub', ua::text, false);
  caught:=false; begin perform public.issue_invoice(noninv,'noninv-key'); exception when sqlstate 'PT409' then caught:=true; msg:=sqlerrm; get stacked diagnostics detail_txt = pg_exception_detail; end;
  if not caught or msg<>'invalid_invoice_state' or detail_txt<>'not_an_invoice' then raise exception 'non-invoice issuance not rejected (% / %)', msg, detail_txt; end if;
  delete from public.invoices where id=noninv;   -- isolate: never leaves a stray credit-note fixture behind

  -- (1) same original + same key -> replay (inv was fully credited with 'credit-1').
  r := public.create_credit_note(inv,'credit-1');
  if (r->>'idempotent_replay')::boolean is not true or (r->>'created')::boolean is not false then raise exception 'credit replay (same key) failed'; end if;
  -- (2) same original + a DIFFERENT key -> already credited (full reversal is one-shot).
  caught:=false; begin perform public.create_credit_note(inv,'credit-2'); exception when sqlstate 'PT409' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg<>'invoice_already_credited' then raise exception 'second credit of same invoice not rejected (%)', msg; end if;
  -- (3) the 'credit-1' key reused for ANOTHER original -> idempotency conflict (PT431).
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'invoice','draft','EUR','Other Ltd') returning id into credit_orig;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (credit_orig,ha,'Other','extra',1,7000,20,7000,0);
  perform public.issue_invoice(credit_orig,'credit-orig-key');
  caught:=false; begin perform public.create_credit_note(credit_orig,'credit-1'); exception when sqlstate 'PT431' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg<>'invoice_idempotency_conflict' then raise exception 'reused credit key not rejected (%)', msg; end if;

  -- (4) an old issued invoice whose FROZEN snapshot lacks the seller identity cannot be
  -- credited, and the failed attempt must not consume an invoice number.
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'invoice','draft','EUR','Legacy Ltd') returning id into legacy_inv;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (legacy_inv,ha,'Legacy','extra',1,9000,20,9000,0);
  perform public.issue_invoice(legacy_inv,'legacy-issue-key');
  -- simulate a pre-snapshot legacy row: blank the frozen seller identity (bypass immutability).
  perform set_config('app.bypass_invoice_immutability','on',true);
  update public.invoices set seller_name=null, seller_legal_name=null where id=legacy_inv;
  perform set_config('app.bypass_invoice_immutability','off',true);
  select last_number into seq_before from public.invoice_sequences where hotel_id=ha and year=extract(year from now())::int;
  caught:=false; begin perform public.create_credit_note(legacy_inv,'legacy-credit-key'); exception when sqlstate 'PT422' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg<>'legacy_invoice_snapshot_missing' then raise exception 'legacy snapshot not rejected (%)', msg; end if;
  select last_number into seq_after from public.invoice_sequences where hotel_id=ha and year=extract(year from now())::int;
  if seq_before<>seq_after then raise exception 'legacy rejection advanced numbering % -> %', seq_before, seq_after; end if;
  -- the very next real issuance is contiguous: no number was silently burned.
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,null,'invoice','draft','EUR','Next Ltd') returning id into next_inv;
  insert into public.invoice_items (invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
  values (next_inv,ha,'Next','extra',1,3000,20,3000,0);
  r := public.issue_invoice(next_inv,'next-key');
  if right(r->>'invoice_number',4) <> lpad((seq_before+1)::text,4,'0') then raise exception 'numbering not contiguous after legacy rejection: % (expected %)', r->>'invoice_number', seq_before+1; end if;

  -- (8) through every credit attempt above, the ORIGINAL invoice's items are untouched.
  if (select count(*) from public.invoice_items where invoice_id=inv) <> 2
     or (select coalesce(sum(line_gross_cents),0) from public.invoice_items where invoice_id=inv) <> 23200 then raise exception 'original invoice items mutated'; end if;

  raise notice 'I6 credit idempotency: replay/already-credited/conflict, legacy-snapshot no-number, standalone+non-invoice, checkout detail, original items intact';

  -- ============ I7 composite tenant FK behaviour (isolated fixtures) ============
  -- Same-hotel links succeed; cross-hotel links raise a foreign-key violation; a
  -- parent delete nulls ONLY the linked id (column-specific SET NULL) while
  -- the composite tenant key keeps hotel_id intact.
  -- Cross-hotel FK fixtures: seed reservations, invoices AND payments as the
  -- trusted backend (no JWT subject) so the role-authorization triggers exempt
  -- this setup — hotel A's owner is not a member of hotel B, and this section
  -- tests FK/tenant links, not create/draft/payment authz.
  perform set_config('request.jwt.claim.sub','',true);
  insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (gen_random_uuid(),ha,'a9111111-0000-0000-0000-000000000001','confirmed','2036-01-01','2036-01-03',1,0,'overnight') returning id into fk_res_a;
  insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (gen_random_uuid(),hb,'b9111111-0000-0000-0000-000000000001','confirmed','2036-01-01','2036-01-03',1,0,'overnight') returning id into fk_res_b;
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),ha,fk_res_a,'invoice','draft','EUR','FK A') returning id into fk_inv_a;
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (gen_random_uuid(),hb,fk_res_b,'invoice','draft','EUR','FK B') returning id into fk_inv_b;
  insert into public.payments (id,hotel_id,reservation_id,type,method,amount_cents,currency,idempotency_key,request_fingerprint)
  values (gen_random_uuid(),ha,fk_res_a,'charge','cash',1000,'EUR','fk-pay-a','fp-a') returning id into fk_pay_a;
  insert into public.payments (id,hotel_id,reservation_id,type,method,amount_cents,currency,idempotency_key,request_fingerprint)
  values (gen_random_uuid(),hb,fk_res_b,'charge','cash',1000,'EUR','fk-pay-b','fp-b') returning id into fk_pay_b;
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- (1) same-hotel invoice link succeeds
  insert into public.folio_entries (id,hotel_id,reservation_id,invoice_id,entry_type,description,amount_cents)
  values (gen_random_uuid(),ha,fk_res_a,fk_inv_a,'charge','same-hotel invoice',1000) returning id into fe;
  -- (2) cross-hotel invoice link fails (composite (ha, invoice_of_hb) does not exist)
  caught:=false; begin insert into public.folio_entries (id,hotel_id,reservation_id,invoice_id,entry_type,description,amount_cents)
    values (gen_random_uuid(),ha,fk_res_a,fk_inv_b,'charge','cross-hotel invoice',1000); exception when foreign_key_violation then caught:=true; end;
  if not caught then raise exception 'cross-hotel invoice folio link accepted'; end if;
  -- (3) same-hotel payment link succeeds
  insert into public.folio_entries (id,hotel_id,reservation_id,payment_id,entry_type,description,amount_cents)
  values (gen_random_uuid(),ha,fk_res_a,fk_pay_a,'payment','same-hotel payment',-1000) returning id into fe2;
  -- (4) cross-hotel payment link fails
  caught:=false; begin insert into public.folio_entries (id,hotel_id,reservation_id,payment_id,entry_type,description,amount_cents)
    values (gen_random_uuid(),ha,fk_res_a,fk_pay_b,'payment','cross-hotel payment',-1000); exception when foreign_key_violation then caught:=true; end;
  if not caught then raise exception 'cross-hotel payment folio link accepted'; end if;
  -- (5) same-hotel reservation-only link succeeds
  insert into public.folio_entries (id,hotel_id,reservation_id,entry_type,description,amount_cents)
  values (gen_random_uuid(),ha,fk_res_a,'charge','same-hotel reservation',500);
  -- (6) cross-hotel reservation link fails
  caught:=false; begin insert into public.folio_entries (id,hotel_id,reservation_id,entry_type,description,amount_cents)
    values (gen_random_uuid(),ha,fk_res_b,'charge','cross-hotel reservation',500); exception when foreign_key_violation then caught:=true; end;
  if not caught then raise exception 'cross-hotel reservation folio link accepted'; end if;

  -- (7,8,9) A parent delete nulls ONLY the linked id; hotel_id stays intact. The
  -- folio ledger (and payments) are append-only, so temporarily lift those guards to
  -- observe the raw FK delete behaviour on these ISOLATED test rows, then restore them.
  alter table public.folio_entries disable trigger enforce_folio_entries_append_only;
  alter table public.payments disable trigger enforce_payments_append_only;
  delete from public.invoices where id=fk_inv_a;              -- deletable draft invoice
  select hotel_id,invoice_id into v_hotel,v_link from public.folio_entries where id=fe;
  if v_link is not null then raise exception 'invoice delete did not null invoice_id (%)', v_link; end if;
  if v_hotel is null or v_hotel is distinct from ha then raise exception 'invoice delete altered hotel_id (%)', v_hotel; end if;
  delete from public.payments where id=fk_pay_a;              -- deletable test payment
  select hotel_id,payment_id into v_hotel,v_link from public.folio_entries where id=fe2;
  if v_link is not null then raise exception 'payment delete did not null payment_id (%)', v_link; end if;
  if v_hotel is null or v_hotel is distinct from ha then raise exception 'payment delete altered hotel_id (%)', v_hotel; end if;
  alter table public.payments enable trigger enforce_payments_append_only;
  alter table public.folio_entries enable trigger enforce_folio_entries_append_only;

  -- (10) Column-specific SET NULL must never clear hotel_id. The reservation
  -- parent remains restrictive. Do not rely on referential trigger ordering.
  if not exists (select 1 from pg_constraint where conrelid='public.folio_entries'::regclass
      and conname='folio_entries_hotel_invoice_fkey' and confdeltype='n'
      and pg_get_constraintdef(oid) ilike '%on delete set null (invoice_id)%')
    or not exists (select 1 from pg_constraint where conrelid='public.folio_entries'::regclass
      and conname='folio_entries_hotel_payment_fkey' and confdeltype='n'
      and pg_get_constraintdef(oid) ilike '%on delete set null (payment_id)%')
    or not exists (select 1 from pg_constraint where conrelid='public.folio_entries'::regclass
      and conname='folio_entries_hotel_reservation_fkey' and confdeltype='a') then
    raise exception 'composite folio FK delete behavior is unsafe'; end if;
  -- (11) single-column invoice/payment FKs still contain ON DELETE SET NULL
  if (select count(*) from pg_constraint
      where conname in ('folio_entries_invoice_id_fkey','folio_entries_payment_id_fkey')
        and confdeltype='n' and pg_get_constraintdef(oid) ilike '%on delete set null%') <> 2 then
    raise exception 'single-column invoice/payment folio FK is not SET NULL'; end if;

  raise notice 'I7 composite FK: same/cross-hotel invoice+payment+reservation links, delete nulls only the linked id, catalog confdeltype n/n/a + n/n';

  -- ============ I8 checkout override authorization matrix (isolated per role) ============
  -- One member per role, each with its OWN floating reservation + issued invoice that
  -- produces a positive open balance. Allowed roles override; forbidden roles are denied.
  for rrec in select * from (values
      ('owner','allow'),('manager','allow'),('accounting','allow'),
      ('front_office','deny'),('housekeeping','deny'),('staff','deny')
    ) as t(rolename, expect) loop
    v_uid := gen_random_uuid();
    insert into auth.users(id,email) values (v_uid, rrec.rolename||'-'||left(v_uid::text,8)||'@roles.test');
    insert into public.hotel_members(hotel_id,user_id,role) values (ha,v_uid,rrec.rolename);
    -- owner seeds the reservation + issued invoice (a real positive balance)
    perform set_config('request.jwt.claim.sub', ua::text, false);
    ovr_res := gen_random_uuid(); ovr_inv := gen_random_uuid();
    insert into public.reservations(id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
      values (ovr_res,ha,null,'a9111111-0000-0000-0000-000000000001','checked_in','2037-01-01','2037-01-03',1,0,'overnight');
    insert into public.invoices(id,hotel_id,reservation_id,type,status,currency,bill_to_name)
      values (ovr_inv,ha,ovr_res,'invoice','draft','EUR','Balance Ltd');
    insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order)
      values (ovr_inv,ha,'Room','accommodation',1,15000,10,15000,0);
    perform public.issue_invoice(ovr_inv,'ovr-issue-'||left(ovr_inv::text,8));
    v_bal := (public.calculate_reservation_balance(ha,ovr_res)->>'open_cents')::int;
    -- act AS the role member
    perform set_config('request.jwt.claim.sub', v_uid::text, false);
    if rrec.expect='allow' then
      v_status := public.checkout_reservation(ha,ovr_res,true,'  ok reason  ')->>'status';
      if v_status <> 'checked_out' then raise exception '% override did not reach checked_out (%)', rrec.rolename, v_status; end if;
      select count(*) into v_audit from public.checkout_balance_overrides where reservation_id=ovr_res;
      if v_audit <> 1 then raise exception '% expected exactly 1 audit row, got %', rrec.rolename, v_audit; end if;
      select * into orow from public.checkout_balance_overrides where reservation_id=ovr_res;
      if orow.open_balance_cents <> v_bal then raise exception '% audit balance % <> authoritative %', rrec.rolename, orow.open_balance_cents, v_bal; end if;
      if orow.reason <> 'ok reason' then raise exception '% override reason not trimmed/stored (%)', rrec.rolename, orow.reason; end if;
      if orow.authorized_by <> v_uid then raise exception '% authorized_by % <> auth.uid %', rrec.rolename, orow.authorized_by, v_uid; end if;
      any_ovr_res := ovr_res;   -- keep one row for the append-only assertions below
    else
      caught:=false; begin perform public.checkout_reservation(ha,ovr_res,true,'try'); exception when sqlstate 'PT403' then caught:=true; msg:=sqlerrm; end;
      if not caught or msg<>'checkout_override_forbidden' then raise exception '% override not forbidden (%)', rrec.rolename, msg; end if;
      if (select status from public.reservations where id=ovr_res) <> 'checked_in' then raise exception '% reservation changed despite a forbidden override', rrec.rolename; end if;
      if (select count(*) from public.checkout_balance_overrides where reservation_id=ovr_res) <> 0 then raise exception '% wrote an audit row despite a forbidden override', rrec.rolename; end if;
    end if;
  end loop;
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- blank/whitespace override reason -> PT400, no audit row
  miss_res := gen_random_uuid(); miss_inv := gen_random_uuid();
  insert into public.reservations(id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
    values (miss_res,ha,null,'a9111111-0000-0000-0000-000000000001','checked_in','2038-01-01','2038-01-03',1,0,'overnight');
  insert into public.invoices(id,hotel_id,reservation_id,type,status,currency,bill_to_name) values (miss_inv,ha,miss_res,'invoice','draft','EUR','Balance Ltd');
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values (miss_inv,ha,'Room','accommodation',1,15000,10,15000,0);
  perform public.issue_invoice(miss_inv,'miss-issue');
  caught:=false; begin perform public.checkout_reservation(ha,miss_res,true,'   '); exception when sqlstate 'PT400' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg<>'checkout_override_reason_required' then raise exception 'blank override reason not rejected (%)', msg; end if;
  if (select count(*) from public.checkout_balance_overrides where reservation_id=miss_res) <> 0 then raise exception 'blank-reason attempt wrote an audit row'; end if;

  -- normal blocked checkout (no override) -> PT443, DETAIL = authoritative open balance
  blk_res := gen_random_uuid(); blk_inv := gen_random_uuid();
  insert into public.reservations(id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
    values (blk_res,ha,null,'a9111111-0000-0000-0000-000000000001','checked_in','2038-02-01','2038-02-03',1,0,'overnight');
  insert into public.invoices(id,hotel_id,reservation_id,type,status,currency,bill_to_name) values (blk_inv,ha,blk_res,'invoice','draft','EUR','Balance Ltd');
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values (blk_inv,ha,'Room','accommodation',1,15000,10,15000,0);
  perform public.issue_invoice(blk_inv,'blk-issue');
  v_bal := (public.calculate_reservation_balance(ha,blk_res)->>'open_cents')::int;
  caught:=false; begin perform public.checkout_reservation(ha,blk_res,false,null); exception when sqlstate 'PT443' then caught:=true; msg:=sqlerrm; get stacked diagnostics detail_txt = pg_exception_detail; end;
  if not caught or msg<>'checkout_balance_due' then raise exception 'blocked checkout not raised (%)', msg; end if;
  if detail_txt <> v_bal::text then raise exception 'blocked checkout detail % <> authoritative balance %', detail_txt, v_bal; end if;
  if (select count(*) from public.checkout_balance_overrides where reservation_id=blk_res) <> 0 then raise exception 'blocked checkout wrote an audit row'; end if;

  -- audit insert + a FAILED transition roll back together (no orphan audit row)
  roll_res := gen_random_uuid(); roll_inv := gen_random_uuid();
  insert into public.reservations(id,hotel_id,room_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
    values (roll_res,ha,null,'a9111111-0000-0000-0000-000000000001','confirmed','2038-03-01','2038-03-03',1,0,'overnight');  -- confirmed, NOT checked_in
  insert into public.invoices(id,hotel_id,reservation_id,type,status,currency,bill_to_name) values (roll_inv,ha,roll_res,'invoice','draft','EUR','Balance Ltd');
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values (roll_inv,ha,'Room','accommodation',1,15000,10,15000,0);
  perform public.issue_invoice(roll_inv,'roll-issue');
  -- owner clears the role gate and inserts the audit row, then the confirmed->checked_out
  -- transition is invalid (PT409) and the whole call rolls back with it.
  caught:=false; begin perform public.checkout_reservation(ha,roll_res,true,'approved'); exception when sqlstate 'PT409' then caught:=true; msg:=sqlerrm; end;
  if not caught then raise exception 'invalid checkout transition not raised'; end if;
  if (select count(*) from public.checkout_balance_overrides where reservation_id=roll_res) <> 0 then raise exception 'failed transition left an orphan audit row'; end if;
  if (select status from public.reservations where id=roll_res) <> 'confirmed' then raise exception 'reservation changed despite a failed checkout'; end if;

  -- checkout_balance_overrides is not client-writable: RLS exposes only SELECT to
  -- authenticated (INSERT is rejected; UPDATE/DELETE reach no writable rows), and the
  -- append-only trigger blocks even a privileged (RLS-bypassing) UPDATE/DELETE.
  caught:=false; begin set local role authenticated;
    insert into public.checkout_balance_overrides(hotel_id,reservation_id,open_balance_cents,currency,reason,authorized_by) values (ha,any_ovr_res,100,'EUR','x',ua);
    exception when others then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated INSERT into overrides was not rejected'; end if;
  select reason into msg from public.checkout_balance_overrides where reservation_id=any_ovr_res;   -- snapshot
  set local role authenticated; update public.checkout_balance_overrides set reason='hacked' where reservation_id=any_ovr_res; reset role;
  if (select reason from public.checkout_balance_overrides where reservation_id=any_ovr_res) is distinct from msg then raise exception 'authenticated UPDATE changed an override row'; end if;
  set local role authenticated; delete from public.checkout_balance_overrides where reservation_id=any_ovr_res; reset role;
  if (select count(*) from public.checkout_balance_overrides where reservation_id=any_ovr_res) <> 1 then raise exception 'authenticated DELETE removed an override row'; end if;
  -- even a privileged (RLS-bypassing) UPDATE/DELETE is blocked by the append-only trigger (23514)
  caught:=false; begin update public.checkout_balance_overrides set reason='z' where reservation_id=any_ovr_res; exception when sqlstate '23514' then caught:=true; end;
  if not caught then raise exception 'privileged UPDATE of overrides not blocked by append-only'; end if;
  caught:=false; begin delete from public.checkout_balance_overrides where reservation_id=any_ovr_res; exception when sqlstate '23514' then caught:=true; end;
  if not caught then raise exception 'privileged DELETE of overrides not blocked by append-only'; end if;

  raise notice 'I8 checkout override: role matrix (owner/manager/accounting allow; front_office/housekeeping/staff deny), blank-reason PT400, blocked PT443 detail, failed-transition rollback, append-only overrides';
end $$;

\echo ALL INVOICE FOLIO DO-BLOCK TESTS COMPLETED
