-- Commercial pricing administration workspace support.
--
-- Forward-only. Historical pricing migrations remain untouched.
-- The only new database primitive is an atomic price-code + agency-link save so
-- the UI cannot update `rate_plans` and then fail halfway through the canonical
-- `rate_plan_agencies` M:N relation.

begin;

do $$ begin
  if to_regclass('public.rate_plans') is null
     or to_regclass('public.rate_plan_agencies') is null
     or to_regclass('public.agencies') is null then
    raise exception 'migration_prerequisite_missing: commercial pricing core';
  end if;
end $$;

create or replace function public.save_commercial_price_code_admin(
  p_hotel_id uuid,
  p_rate_plan_id uuid,
  p_code text,
  p_name text,
  p_commercial_name text,
  p_currency text,
  p_price_source text,
  p_b2c_visible boolean,
  p_b2b_visible boolean,
  p_commission_type text,
  p_commission_value numeric,
  p_commission_included boolean,
  p_tax_included boolean,
  p_markup_percent numeric,
  p_notes text,
  p_agency_links jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid := p_rate_plan_id;
  v_links jsonb := coalesce(p_agency_links, '[]'::jsonb);
  v_link jsonb;
  v_agency uuid;
  v_default_count integer := 0;
  v_seen uuid[] := '{}';
begin
  if auth.uid() is null then
    raise exception 'pricing_auth_required' using errcode='PT401';
  end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'pricing_forbidden' using errcode='42501';
  end if;

  if nullif(btrim(coalesce(p_code,'')), '') is null
     or nullif(btrim(coalesce(p_name,'')), '') is null then
    raise exception 'price_code_required' using errcode='PT422';
  end if;
  if upper(coalesce(p_currency,'')) !~ '^[A-Z]{3}$' then
    raise exception 'pricing_currency_invalid' using errcode='PT422';
  end if;
  if coalesce(p_price_source,'') not in ('hotel_daily','contract_daily','derived') then
    raise exception 'pricing_source_invalid' using errcode='PT422';
  end if;
  if coalesce(p_commission_type,'') not in ('percent','fixed','none') then
    raise exception 'pricing_commission_type_invalid' using errcode='PT422';
  end if;
  if coalesce(p_commission_value,0) < 0 or coalesce(p_markup_percent,0) < 0 then
    raise exception 'pricing_amount_invalid' using errcode='PT422';
  end if;
  if jsonb_typeof(v_links) <> 'array' then
    raise exception 'pricing_agency_links_invalid' using errcode='PT422';
  end if;

  -- Validate the full link payload before any write. Direct Data API callers are
  -- not trusted, even though the app action validates the same shape with Zod.
  for v_link in select * from jsonb_array_elements(v_links) loop
    if jsonb_typeof(v_link) <> 'object'
       or (v_link - array['agency_id','is_default','priority','valid_from','valid_to','active']) <> '{}'::jsonb then
      raise exception 'pricing_agency_links_invalid' using errcode='PT422';
    end if;
    if coalesce(v_link->>'agency_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'pricing_agency_links_invalid' using errcode='PT422';
    end if;
    v_agency := (v_link->>'agency_id')::uuid;
    if v_agency = any(v_seen) then
      raise exception 'pricing_agency_links_duplicate' using errcode='PT422';
    end if;
    v_seen := v_seen || v_agency;
    if not exists (select 1 from public.agencies a where a.id=v_agency and a.hotel_id=p_hotel_id) then
      raise exception 'pricing_agency_invalid' using errcode='PT403';
    end if;
    if coalesce((v_link->>'is_default')::boolean,false) then
      v_default_count := v_default_count + 1;
    end if;
    if nullif(v_link->>'valid_from','') is not null
       and nullif(v_link->>'valid_to','') is not null
       and (v_link->>'valid_to')::date < (v_link->>'valid_from')::date then
      raise exception 'pricing_agency_link_dates_invalid' using errcode='PT422';
    end if;
  end loop;
  if v_default_count > 1 then
    raise exception 'pricing_agency_default_invalid' using errcode='PT422';
  end if;

  if v_id is null then
    insert into public.rate_plans(
      hotel_id, code, name, commercial_name, currency, price_source,
      b2c_visible, b2b_visible, commission_type, commission_value,
      commission_included, tax_included, markup_percent, commercial_notes,
      meal_plan, pricing_model, is_refundable, active, agency_id
    ) values (
      p_hotel_id, upper(btrim(p_code)), btrim(p_name), nullif(btrim(p_commercial_name),''),
      upper(p_currency), p_price_source, coalesce(p_b2c_visible,false), coalesce(p_b2b_visible,true),
      p_commission_type, coalesce(p_commission_value,0), coalesce(p_commission_included,false),
      coalesce(p_tax_included,true), coalesce(p_markup_percent,0), nullif(btrim(p_notes),''),
      'RO', 'PER_ROOM', true, true, null
    ) returning id into v_id;
  else
    if not exists (select 1 from public.rate_plans where id=v_id and hotel_id=p_hotel_id) then
      raise exception 'pricing_rate_plan_invalid' using errcode='PT404';
    end if;
    update public.rate_plans set
      code=upper(btrim(p_code)),
      name=btrim(p_name),
      commercial_name=nullif(btrim(p_commercial_name),''),
      currency=upper(p_currency),
      price_source=p_price_source,
      b2c_visible=coalesce(p_b2c_visible,false),
      b2b_visible=coalesce(p_b2b_visible,true),
      commission_type=p_commission_type,
      commission_value=coalesce(p_commission_value,0),
      commission_included=coalesce(p_commission_included,false),
      tax_included=coalesce(p_tax_included,true),
      markup_percent=coalesce(p_markup_percent,0),
      commercial_notes=nullif(btrim(p_notes),''),
      -- Legacy single-agency ownership is deliberately retired by this workspace.
      -- The canonical resolver input is rate_plan_agencies.
      agency_id=null,
      config_version=coalesce(config_version,0)+1,
      updated_at=now()
    where id=v_id and hotel_id=p_hotel_id;
  end if;

  delete from public.rate_plan_agencies
   where hotel_id=p_hotel_id and rate_plan_id=v_id;

  for v_link in select * from jsonb_array_elements(v_links) loop
    v_agency := (v_link->>'agency_id')::uuid;
    if coalesce((v_link->>'is_default')::boolean,false) then
      -- Selecting this price code as an agency default atomically clears any old
      -- default for the same agency before the partial-unique index is checked.
      update public.rate_plan_agencies
         set is_default=false, updated_at=now()
       where hotel_id=p_hotel_id and agency_id=v_agency and is_default=true;
    end if;
    insert into public.rate_plan_agencies(
      hotel_id, rate_plan_id, agency_id, is_default, priority,
      valid_from, valid_to, active
    ) values (
      p_hotel_id, v_id, v_agency,
      coalesce((v_link->>'is_default')::boolean,false),
      coalesce(nullif(v_link->>'priority','')::integer,100),
      nullif(v_link->>'valid_from','')::date,
      nullif(v_link->>'valid_to','')::date,
      coalesce((v_link->>'active')::boolean,true)
    );
  end loop;

  return v_id;
end $$;

revoke all on function public.save_commercial_price_code_admin(
  uuid,uuid,text,text,text,text,text,boolean,boolean,text,numeric,boolean,boolean,numeric,text,jsonb
) from public, anon, service_role;
grant execute on function public.save_commercial_price_code_admin(
  uuid,uuid,text,text,text,text,text,boolean,boolean,text,numeric,boolean,boolean,numeric,text,jsonb
) to authenticated;

commit;
