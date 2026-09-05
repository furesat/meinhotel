-- Compatibility correction for 20260905143000_pos_security_integrity.sql.
-- The complete-basket RPC already supports owner/manager catalog price overrides
-- and manual lines routed through a revenue code. Keep those trusted semantics
-- while continuing to neutralize fabricated accounting values from ordinary
-- direct Data API writes.

begin;

create or replace function public.pos_guard_item_write()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare
  v_check public.pos_checks%rowtype;
  v_prod public.products%rowtype;
  v_rc public.revenue_codes%rowtype;
  v_tax public.tax_rates%rowtype;
  v_unit integer;
  v_catalog_unit integer;
  v_rate numeric := 0;
  v_dept uuid;
  v_is_manager boolean;
begin
  if auth.uid() is null then raise exception 'pos_forbidden' using errcode='42501'; end if;
  if not public.has_hotel_role(coalesce(new.hotel_id,old.hotel_id),array['owner','manager','front_office','accounting','staff']) then
    raise exception 'pos_forbidden' using errcode='42501';
  end if;
  v_is_manager := public.has_hotel_role(coalesce(new.hotel_id,old.hotel_id),array['owner','manager']);

  select * into v_check from public.pos_checks
   where id=coalesce(new.check_id,old.check_id) and hotel_id=coalesce(new.hotel_id,old.hotel_id) for update;
  if not found then raise exception 'pos_check_invalid' using errcode='PT404'; end if;
  if v_check.status <> 'open' then raise exception 'pos_check_not_open' using errcode='PT409'; end if;

  if tg_op='DELETE' then return old; end if;

  if new.hotel_id <> v_check.hotel_id or new.check_id <> v_check.id then raise exception 'pos_cross_hotel_item' using errcode='PT403'; end if;
  if new.quantity is null or new.quantity <= 0 or new.quantity > 100000 then raise exception 'pos_quantity_invalid' using errcode='PT422'; end if;

  if tg_op='UPDATE' then
    if new.hotel_id <> old.hotel_id or new.check_id <> old.check_id or new.product_id is distinct from old.product_id
       or new.unit_price_gross_cents <> old.unit_price_gross_cents or new.tax_rate_percent <> old.tax_rate_percent
       or new.department_id is distinct from old.department_id or new.revenue_code_id is distinct from old.revenue_code_id
       or new.description <> old.description then
      raise exception 'pos_item_immutable_field' using errcode='PT423';
    end if;
    new.line_gross_cents := round(new.quantity * new.unit_price_gross_cents);
    return new;
  end if;

  if new.product_id is not null then
    select * into v_prod from public.products where id=new.product_id and hotel_id=new.hotel_id;
    if not found or not coalesce(v_prod.is_active,true) then raise exception 'pos_product_invalid' using errcode='PT403'; end if;
    v_catalog_unit := coalesce(v_prod.price_gross_cents,v_prod.unit_price_gross_cents,0);
    if v_catalog_unit <= 0 then raise exception 'pos_product_zero_price' using errcode='PT422'; end if;

    -- Ordinary operators always get the catalog price. Owner/manager may use the
    -- existing catalog_override workflow, but only the unit price is overridden;
    -- routing, tax and description are still database-derived.
    if v_is_manager and new.unit_price_gross_cents is not null and new.unit_price_gross_cents > 0
       and new.unit_price_gross_cents <> v_catalog_unit then
      v_unit := new.unit_price_gross_cents;
    else
      v_unit := v_catalog_unit;
    end if;

    v_dept := v_prod.department_id;
    v_rate := 0;
    if v_prod.revenue_code_id is not null then
      select * into v_rc from public.revenue_codes where id=v_prod.revenue_code_id and hotel_id=new.hotel_id;
      if not found or not coalesce(v_rc.is_active,false) or not coalesce(v_rc.posts_to_folio,false) then
        raise exception 'pos_revenue_code_unavailable' using errcode='PT422';
      end if;
      v_dept := coalesce(v_prod.department_id,v_rc.department_id);
      if v_rc.tax_rate_id is not null then
        select * into v_tax from public.tax_rates where id=v_rc.tax_rate_id and hotel_id=new.hotel_id and coalesce(is_active,true);
        if not found then raise exception 'pos_tax_rate_invalid' using errcode='PT403'; end if;
        v_rate := coalesce(v_tax.rate_percent,0);
      end if;
    end if;
    if v_dept is not null and not exists(select 1 from public.departments d where d.id=v_dept and d.hotel_id=new.hotel_id and coalesce(d.is_active,true)) then
      raise exception 'pos_department_invalid' using errcode='PT403';
    end if;
    new.revenue_code_id := v_prod.revenue_code_id;
    new.department_id := v_dept;
    new.description := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name),'· '),v_prod.name);
    new.unit_price_gross_cents := v_unit;
    new.tax_rate_percent := v_rate;
    new.line_gross_cents := round(new.quantity * v_unit);
    return new;
  end if;

  -- Manual/custom-price lines are business overrides and remain manager-only.
  if not v_is_manager then raise exception 'pos_manual_forbidden' using errcode='42501'; end if;
  new.description := btrim(coalesce(new.description,''));
  if new.description='' or new.unit_price_gross_cents is null or new.unit_price_gross_cents <= 0 then
    raise exception 'pos_manual_invalid' using errcode='PT422';
  end if;

  -- If the trusted basket supplies a revenue code, derive department + tax from
  -- that same-hotel active code. A direct client cannot smuggle its own tax %.
  if new.revenue_code_id is not null then
    select * into v_rc from public.revenue_codes where id=new.revenue_code_id and hotel_id=new.hotel_id;
    if not found or not coalesce(v_rc.is_active,false) or not coalesce(v_rc.posts_to_folio,false) then
      raise exception 'pos_revenue_code_unavailable' using errcode='PT422';
    end if;
    v_dept := v_rc.department_id;
    v_rate := 0;
    if v_rc.tax_rate_id is not null then
      select * into v_tax from public.tax_rates where id=v_rc.tax_rate_id and hotel_id=new.hotel_id and coalesce(is_active,true);
      if not found then raise exception 'pos_tax_rate_invalid' using errcode='PT403'; end if;
      v_rate := coalesce(v_tax.rate_percent,0);
    end if;
    if v_dept is not null and not exists(select 1 from public.departments d where d.id=v_dept and d.hotel_id=new.hotel_id and coalesce(d.is_active,true)) then
      raise exception 'pos_department_invalid' using errcode='PT403';
    end if;
    new.department_id := v_dept;
    new.tax_rate_percent := v_rate;
  else
    -- Legacy manual UI has no tax_rate_id. It remains owner/manager-only and a
    -- positive rate must match an active same-hotel configured tax rate.
    new.department_id := null;
    if new.tax_rate_percent is null or new.tax_rate_percent < 0 or new.tax_rate_percent > 100 then
      raise exception 'pos_tax_rate_invalid' using errcode='PT422';
    end if;
    if new.tax_rate_percent > 0 and not exists(
      select 1 from public.tax_rates t where t.hotel_id=new.hotel_id and coalesce(t.is_active,true) and t.rate_percent=new.tax_rate_percent
    ) then raise exception 'pos_tax_rate_invalid' using errcode='PT422'; end if;
  end if;

  new.product_id := null;
  new.line_gross_cents := round(new.quantity * new.unit_price_gross_cents);
  return new;
end $$;

revoke all on function public.pos_guard_item_write() from public,anon,authenticated,service_role;

commit;
