-- PostgreSQL trigger functions should return the concrete OLD/NEW row rather
-- than relying on record coalescing. This is an explicit compatibility fix for
-- the POS audit trigger introduced immediately before it.

begin;

create or replace function public.pos_write_audit()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_hotel uuid;
  v_check uuid;
  v_item uuid;
begin
  if tg_op='DELETE' then
    v_hotel := old.hotel_id;
  else
    v_hotel := new.hotel_id;
  end if;

  if tg_table_name='pos_checks' then
    v_check := case when tg_op='DELETE' then old.id else new.id end;
  else
    if tg_op='DELETE' then
      v_check := old.check_id;
      v_item := old.id;
    else
      v_check := new.check_id;
      v_item := new.id;
    end if;
  end if;

  insert into public.pos_audit_log(
    hotel_id,check_id,item_id,entity,action,actor_id,old_values,new_values
  ) values(
    v_hotel,v_check,v_item,
    case when tg_table_name='pos_checks' then 'check' else 'item' end,
    lower(tg_op),auth.uid(),
    case when tg_op='INSERT' then null else to_jsonb(old) end,
    case when tg_op='DELETE' then null else to_jsonb(new) end
  );

  if tg_op='DELETE' then return old; end if;
  return new;
end $$;

revoke all on function public.pos_write_audit() from public,anon,authenticated,service_role;

commit;
