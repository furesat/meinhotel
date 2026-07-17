-- Database proof for 202607170005 payment recording / fiscalization controls.
-- Runs after the normal clean-database harness seed.
\set ON_ERROR_STOP on

do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  hb uuid := 'bbbbbbbb-0000-0000-0000-00000000000b';
  ua uuid := '11111111-0000-0000-0000-000000000001';
  ra uuid := 'ca111111-0000-0000-0000-000000000001';
  rb uuid := 'cb111111-0000-0000-0000-000000000001';
  ia uuid := 'da111111-0000-0000-0000-000000000001';
  ib uuid := 'db111111-0000-0000-0000-000000000001';
  p1 uuid; p2 uuid; r jsonb; caught boolean;
begin
  perform set_config('request.jwt.claim.sub', ua::text, false);
  insert into public.reservations (id,hotel_id,primary_guest_id,status,check_in,check_out,adults,children,reservation_type)
  values (ra,ha,'a9111111-0000-0000-0000-000000000001','confirmed','2030-01-01','2030-01-02',1,0,'overnight'),
         (rb,hb,'b9111111-0000-0000-0000-000000000001','confirmed','2030-01-01','2030-01-02',1,0,'overnight');
  insert into public.invoices (id,hotel_id,reservation_id,type,status,currency,bill_to_name)
  values (ia,ha,ra,'invoice','draft','USD','A'), (ib,hb,rb,'invoice','draft','EUR','B');

  r := public.create_pms_payment(ha,null,ia,'charge','card',1234,' Ref ','', 'same-key');
  p1 := (r->>'payment_id')::uuid;
  if r->>'fiscal_status' <> 'not_required' or (select currency from public.payments where id=p1) <> 'USD' then
    raise exception 'invoice currency / noncash state failed'; end if;
  if (select reservation_id from public.payments where id=p1) <> ra then raise exception 'invoice reservation derivation failed'; end if;
  r := public.create_pms_payment(ha,null,ia,'charge','card',1234,' Ref ','', 'same-key');
  if (r->>'payment_id')::uuid <> p1 or (r->>'idempotent_replay')::boolean is not true then raise exception 'idempotent replay failed'; end if;
  caught := false; begin perform public.create_pms_payment(ha,null,ia,'charge','card',1235,' Ref ','', 'same-key'); exception when sqlstate 'PT431' then caught := true; end;
  if not caught then raise exception 'idempotency conflict not rejected'; end if;
  r := public.create_pms_payment(hb,rb,null,'charge','card',1234,'','', 'same-key');
  if r->>'payment_id' is null then raise exception 'hotel scoped key failed'; end if;
  caught := false; begin perform public.create_pms_payment(ha,rb,null,'charge','card',100,'','', 'foreign-res'); exception when sqlstate 'PT404' then caught := true; end;
  if not caught then raise exception 'foreign reservation accepted'; end if;
  caught := false; begin perform public.create_pms_payment(ha,ra,ib,'charge','card',100,'','', 'foreign-invoice'); exception when sqlstate 'PT404' then caught := true; end;
  if not caught then raise exception 'foreign invoice accepted'; end if;
  caught := false; begin perform public.create_pms_payment(ha,ra,ia,'charge','card',100,'','', 'missing'); exception when sqlstate 'PT400' then caught := true; end;
  if not caught then raise exception 'missing idempotency key accepted'; end if;
  update public.hotels set settings=jsonb_build_object('fiscalization_mode','provider') where id=ha;
  r := public.create_pms_payment(ha,ra,null,'charge','cash',500,'cash','', 'cash-pending'); p2 := (r->>'payment_id')::uuid;
  if r->>'fiscal_status' <> 'pending' then raise exception 'provider cash not pending'; end if;
  raise notice 'P1 tenant, idempotency, currency and initial fiscal states';

  -- Ordinary authenticated callers cannot write payments nor invoke finalization.
  caught := false; begin set local role authenticated; insert into public.payments(hotel_id,reservation_id,type,method,amount_cents,currency,idempotency_key,request_fingerprint) values(ha,ra,'charge','card',1,'EUR','direct','direct'); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated direct payment insert allowed'; end if;
  caught := false; begin set local role authenticated; perform public.finalize_pms_payment_fiscalization(p2,'signed','x','y',null,null); exception when insufficient_privilege then caught:=true; end; reset role;
  if not caught then raise exception 'authenticated finalization allowed'; end if;

  set local role service_role;
  perform public.claim_pms_payment_fiscalization(p2);
  perform public.finalize_pms_payment_fiscalization(p2,'failed',null,null,null,'timeout');
  if (select fiscal_status from public.payments where id=p2) <> 'failed' or (select fiscal_last_error from public.payments where id=p2) <> 'timeout' then raise exception 'failed state not persisted'; end if;
  perform public.claim_pms_payment_fiscalization(p2);
  perform public.finalize_pms_payment_fiscalization(p2,'signed','receipt-1','signature-1','qr-1',null);
  perform public.finalize_pms_payment_fiscalization(p2,'signed','receipt-1','signature-1','qr-1',null);
  caught := false; begin perform public.finalize_pms_payment_fiscalization(p2,'signed','receipt-2','signature-2','qr-2',null); exception when sqlstate 'PT409' then caught:=true; end;
  if not caught then raise exception 'signed fiscal record changed'; end if;
  reset role;
  raise notice 'P2 role grants, failed retry, signed terminal replay';
end $$;

\echo ALL PAYMENT RECORDING DO-BLOCK TESTS COMPLETED
