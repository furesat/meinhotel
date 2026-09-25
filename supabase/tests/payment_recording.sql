-- Database proof for the payment recording / fiscalization state machine
-- (canonical 202607170005 + reconciliation 202607170006).
-- Runs after the normal clean-database harness seed. Every business rejection is
-- asserted on BOTH its SQLSTATE and its stable machine token, because several
-- tokens deliberately share a SQLSTATE.
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  ua uuid := '11111111-0000-0000-0000-000000000001';
  ub uuid := '22222222-0000-0000-0000-000000000002';
  ra uuid := 'ca111111-0000-0000-0000-000000000001';
  ra2 uuid := 'ca111111-0000-0000-0000-000000000002';
  rb uuid := 'cb111111-0000-0000-0000-000000000001';
  ia uuid := 'da111111-0000-0000-0000-000000000001';
  ib uuid := 'db111111-0000-0000-0000-000000000001';
  p1 uuid; p2 uuid; r jsonb; caught boolean; msg text; n int;
begin
  -- Seed cross-hotel reservations/invoices as the TRUSTED BACKEND (no JWT
  -- subject). Post-hardening, the reservation-create and invoice-draft authz
  -- triggers enforce the caller's role in EVERY path keyed on auth.uid(); a
  -- single JWT subject cannot legitimately create rows in two different hotels,
  -- so these fixtures are inserted as system writes (auth.uid() IS NULL).
  perform set_config('request.jwt.claim.sub', '', false);
  insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (ra,ha,'a9111111-0000-0000-0000-000000000001','confirmed','2030-01-01','2030-01-02',1,0,'overnight'),
         (ra2,ha,'a9111111-0000-0000-0000-000000000002','confirmed','2030-02-01','2030-02-02',1,0,'overnight'),
         (rb,hb,'b9111111-0000-0000-0000-000000000001','confirmed','2030-01-01','2030-01-02',1,0,'overnight');
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (ia,ha,ra,'invoice','draft','USD','A'), (ib,hb,rb,'invoice','draft','EUR','B');
  -- Act as hotel A's owning member for the payment operations below.
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- Invoice-derived currency, reservation derivation, non-cash fiscal state.
  r := public.create_pms_payment(ha,null,ia,'charge','card',1234,' Ref ','', 'same-key');
  p1 := (r->>'payment_id')::uuid;
  -- Card is a Barumsatz under the Austrian RKSV: it is fiscalized like cash
  -- (no provider configured here → not_fiscalized), never 'not_required'.
  if r->>'fiscal_status' <> 'not_fiscalized' or (select currency from public.payments where id=p1) <> 'USD' then
    raise exception 'invoice currency / card fiscal state failed (got %)', r->>'fiscal_status'; end if;
  -- A bank transfer is not a Barumsatz: nothing to sign.
  r := public.create_pms_payment(ha,null,ia,'charge','bank_transfer',100,null,null,'bank-transfer-key');
  if r->>'fiscal_status' <> 'not_required' then raise exception 'bank transfer fiscal state failed (got %)', r->>'fiscal_status'; end if;
  r := public.create_pms_payment(ha,null,ia,'charge','card',1234,' Ref ','', 'same-key');
  if (select reservation_id from public.payments where id=p1) <> ra then raise exception 'invoice reservation derivation failed'; end if;

  -- Same key + same fingerprint => idempotent replay of the SAME payment.
  r := public.create_pms_payment(ha,null,ia,'charge','card',1234,' Ref ','', 'same-key');
  if (r->>'payment_id')::uuid <> p1 or (r->>'idempotent_replay')::boolean is not true or (r->>'created')::boolean is not false then
    raise exception 'idempotent replay failed'; end if;

  -- Same key + different fingerprint => PT431 / payment_idempotency_conflict.
  caught := false;
  begin perform public.create_pms_payment(ha,null,ia,'charge','card',1235,' Ref ','', 'same-key');
  exception when sqlstate 'PT431' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_idempotency_conflict' then raise exception 'conflicting fingerprint not rejected as payment_idempotency_conflict (got %)', msg; end if;

  -- Same idempotency key used INDEPENDENTLY by two different hotels: both succeed,
  -- distinct payment rows. (Switch to hotel B's owning member for the second one.)
  r := public.create_pms_payment(ha,ra,null,'charge','card',700,'','', 'cross-hotel-key');
  p2 := (r->>'payment_id')::uuid;
  perform set_config('request.jwt.claim.sub', ub::text, false);
  r := public.create_pms_payment(hb,rb,null,'charge','card',900,'','', 'cross-hotel-key');
  if r->>'payment_id' is null or (r->>'payment_id')::uuid = p2 then raise exception 'per-hotel idempotency key isolation failed'; end if;
  if (select count(*) from public.payments where idempotency_key='cross-hotel-key') <> 2 then raise exception 'cross-hotel key should yield two rows'; end if;
  perform set_config('request.jwt.claim.sub', ua::text, false);

  -- Non-member caller is forbidden (PT401 / payment_forbidden).
  caught := false;
  begin perform public.create_pms_payment(hb,rb,null,'charge','card',100,'','', 'forbidden-key');
  exception when sqlstate 'PT401' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_forbidden' then raise exception 'non-member payment not forbidden (got %)', msg; end if;

  -- Foreign reservation / invoice within an owned hotel => PT404 / payment_not_found.
  caught := false;
  begin perform public.create_pms_payment(ha,rb,null,'charge','card',100,'','', 'foreign-res');
  exception when sqlstate 'PT404' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_not_found' then raise exception 'foreign reservation accepted (got %)', msg; end if;
  caught := false;
  begin perform public.create_pms_payment(ha,ra,ib,'charge','card',100,'','', 'foreign-invoice');
  exception when sqlstate 'PT404' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_not_found' then raise exception 'foreign invoice accepted (got %)', msg; end if;

  -- Invoice / reservation mismatch => PT409 / invoice_reservation_mismatch.
  -- (Invoice ia belongs to reservation ra; passing ra2 must be rejected.)
  caught := false;
  begin perform public.create_pms_payment(ha,ra2,ia,'charge','card',100,'','', 'mismatch-key');
  exception when sqlstate 'PT409' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'invoice_reservation_mismatch' then raise exception 'invoice/reservation mismatch not rejected (got %)', msg; end if;

  -- Missing idempotency key: NULL and whitespace-only both => PT400 /
  -- payment_idempotency_key_required (NOT a non-empty 'missing' string).
  caught := false;
  begin perform public.create_pms_payment(ha,ra,ia,'charge','card',100,'','', null);
  exception when sqlstate 'PT400' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_idempotency_key_required' then raise exception 'null idempotency key accepted (got %)', msg; end if;
  caught := false;
  begin perform public.create_pms_payment(ha,ra,ia,'charge','card',100,'','', '   ');
  exception when sqlstate 'PT400' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'payment_idempotency_key_required' then raise exception 'whitespace idempotency key accepted (got %)', msg; end if;

  -- Cash disabled => PT422 / cash_disabled (distinct token from invalid_payment_target).
  update public.hotels set settings=jsonb_build_object('cash_handling_enabled','false') where id=ha;
  caught := false;
  begin perform public.create_pms_payment(ha,ra,null,'charge','cash',500,'','', 'cash-disabled-key');
  exception when sqlstate 'PT422' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'cash_disabled' then raise exception 'cash disabled not rejected as cash_disabled (got %)', msg; end if;

  -- Bad target shape also PT422 but the DISTINCT token invalid_payment_target.
  caught := false;
  begin perform public.create_pms_payment(ha,null,null,'charge','card',100,'','', 'no-target-key');
  exception when sqlstate 'PT422' then caught := true; msg := sqlerrm; end;
  if not caught or msg <> 'invalid_payment_target' then raise exception 'missing target not rejected as invalid_payment_target (got %)', msg; end if;

  -- Provider mode makes a fresh cash payment enter the pending fiscal state.
  update public.hotels set settings=jsonb_build_object('fiscalization_mode','provider') where id=ha;
  r := public.create_pms_payment(ha,ra,null,'charge','cash',500,'cash','', 'cash-pending'); p2 := (r->>'payment_id')::uuid;
  if r->>'fiscal_status' <> 'pending' or (r->>'needs_fiscalization')::boolean is not true then raise exception 'provider cash not pending'; end if;
  raise notice 'P1 tenant, idempotency, currency, per-hotel isolation, distinct-token rejections and initial fiscal states';

  -- ================= Privilege matrix =================
  -- Ordinary authenticated members can never write payments directly.
  caught := false;
  begin set local role authenticated; insert into public.payments(hotel_id,reservation_id,type,method,amount_cents,currency,idempotency_key,request_fingerprint) values(ha,ra,'charge','card',1,'EUR','direct','direct'); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated direct payment insert allowed'; end if;
  -- UPDATE / DELETE by authenticated match zero rows (no update/delete policy) and change nothing.
  set local role authenticated; update public.payments set amount_cents=amount_cents+1 where id=p1; get diagnostics n = row_count; reset role;
  if n <> 0 or (select amount_cents from public.payments where id=p1) <> 1234 then raise exception 'authenticated payment update leaked'; end if;
  set local role authenticated; delete from public.payments where id=p1; get diagnostics n = row_count; reset role;
  if n <> 0 or not exists (select 1 from public.payments where id=p1) then raise exception 'authenticated payment delete leaked'; end if;

  -- Authenticated cannot claim or finalize fiscalization.
  caught := false;
  begin set local role authenticated; perform public.claim_pms_payment_fiscalization(p2); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated fiscal claim allowed'; end if;
  caught := false;
  begin set local role authenticated; perform public.finalize_pms_payment_fiscalization(p2,'signed','x','y',null,null); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated finalization allowed'; end if;

  -- ================= Fiscal state machine (service_role) =================
  set local role service_role;
  perform public.claim_pms_payment_fiscalization(p2);
  perform public.finalize_pms_payment_fiscalization(p2,'failed',null,null,null,'timeout');
  if (select fiscal_status from public.payments where id=p2) <> 'failed' or (select fiscal_last_error from public.payments where id=p2) <> 'timeout' then raise exception 'failed state not persisted'; end if;
  -- Recovery: claim again after a failure, then sign => terminal signed.
  perform public.claim_pms_payment_fiscalization(p2);
  perform public.finalize_pms_payment_fiscalization(p2,'signed','receipt-1','signature-1','qr-1',null);
  if (select fiscal_status from public.payments where id=p2) <> 'signed' then raise exception 'signed state not terminal'; end if;
  -- Identical signed result is an idempotent replay.
  r := public.finalize_pms_payment_fiscalization(p2,'signed','receipt-1','signature-1','qr-1',null);
  if (r->>'idempotent_replay')::boolean is not true then raise exception 'identical signed replay not idempotent'; end if;
  -- A conflicting signed result is rejected; the terminal record is immutable.
  caught := false;
  begin perform public.finalize_pms_payment_fiscalization(p2,'signed','receipt-2','signature-2','qr-2',null); exception when sqlstate 'PT409' then caught:=true; msg:=sqlerrm; end;
  if not caught or msg <> 'invalid_fiscal_transition' then raise exception 'conflicting signed result accepted (got %)', msg; end if;
  if (select fiscal_receipt_id from public.payments where id=p2) <> 'receipt-1' then raise exception 'signed fiscal record changed'; end if;
  reset role;
  raise notice 'P2 privilege matrix, failed retry, signed terminal, idempotent replay and conflicting-result rejection';
end $$;

\echo ALL PAYMENT RECORDING DO-BLOCK TESTS COMPLETED
