-- Commercial pricing core (ADR-001): evolve rate_plans into the Price Code /
-- Rate Code entity and add agency commercial profiles, a many-to-many
-- price-code<->agency link, first-class agency contracts with date-ranged
-- occupancy rate periods, an ordinal child-price matrix, and an append-only
-- commercial audit log.
--
-- ADDITIVE + IDEMPOTENT + PG-version-safe (avoids the PG15-only column-list
-- variant of the nullifying delete action).
-- Money is integer cents; percentages numeric(6,3); exchange rate numeric(18,8).
-- Cross-tenant safety uses same-hotel composite FKs (hotel_id, x_id) ->
-- t(hotel_id, id); existing production data is preserved and backfilled.
--
-- This migration REUSES the canonical rate_plans columns is_refundable /
-- board_type_id / rate_type_id and does NOT add duplicate commercial copies of
-- them (see ADR-001 + review item 1). Owner MUST apply this manually in the
-- Supabase SQL editor. It does not modify any historical migration.

-- 0) Composite (hotel_id, id) unique keys on FK targets that lack them, so the
--    same-hotel composite foreign keys below have something to reference.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rate_plans','agencies','room_types','board_types','rate_types','age_bands','markets','segments','source_codes'] LOOP
    IF to_regclass(format('public.%I', t)) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = format('%s_hotel_id_id_key', t)
           AND conrelid = format('public.%I', t)::regclass
       ) THEN
      EXECUTE format('alter table public.%I add constraint %I unique (hotel_id, id)', t, format('%s_hotel_id_id_key', t));
    END IF;
  END LOOP;
END $$;

-- 1) Price-code groups ────────────────────────────────────────────────────────
create table if not exists public.rate_plan_groups (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  active boolean not null default true,
  sort_order integer not null default 0,
  parent_group_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rate_plan_groups_unique_code unique (hotel_id, code),
  constraint rate_plan_groups_hotel_id_id_key unique (hotel_id, id)
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plan_groups_parent_same_hotel_fk' AND conrelid = 'public.rate_plan_groups'::regclass) THEN
    ALTER TABLE public.rate_plan_groups
      ADD CONSTRAINT rate_plan_groups_parent_same_hotel_fk
      FOREIGN KEY (hotel_id, parent_group_id) REFERENCES public.rate_plan_groups (hotel_id, id);
  END IF;
END $$;

-- 2) Extend rate_plans as the commercial Price Code / Rate Code ────────────────
--    NB: is_refundable / board_type_id / rate_type_id already exist and remain
--    the single canonical columns — no duplicate commercial copies are added.
alter table public.rate_plans
  add column if not exists group_id uuid,
  add column if not exists commercial_name text,
  add column if not exists currency text,
  add column if not exists price_source text,
  add column if not exists is_online_only boolean not null default false,
  add column if not exists b2c_visible boolean,
  add column if not exists b2b_visible boolean not null default true,
  add column if not exists channel_visibility jsonb not null default '[]'::jsonb,
  add column if not exists commission_type text not null default 'none',
  add column if not exists commission_value numeric(12,4) not null default 0,
  add column if not exists commission_included boolean not null default false,
  add column if not exists max_commission_cents integer,
  add column if not exists tax_included boolean not null default true,
  add column if not exists tax_add_behavior text not null default 'inclusive',
  add column if not exists accommodation_component boolean not null default true,
  add column if not exists default_market_id uuid,
  add column if not exists default_segment_id uuid,
  add column if not exists infant_max_age integer,
  add column if not exists small_child_max_age integer,
  add column if not exists older_child_max_age integer,
  add column if not exists children_sorted_by_age boolean not null default true,
  add column if not exists markup_percent numeric(6,3) not null default 0,
  add column if not exists markup_fixed_cents integer not null default 0,
  add column if not exists exchange_rate_type text not null default 'booking_date',
  add column if not exists fixed_exchange_rate numeric(18,8),
  add column if not exists commercial_notes text,
  add column if not exists config_version integer not null default 1,
  add column if not exists updated_at timestamptz not null default now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_price_source_check' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_price_source_check
      CHECK (price_source IS NULL OR price_source IN ('hotel_daily','contract_daily','derived'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_commission_type_check' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_commission_type_check
      CHECK (commission_type IN ('none','percent','fixed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_exchange_rate_type_check' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_exchange_rate_type_check
      CHECK (exchange_rate_type IN ('booking_date','check_in_date','business_date','fixed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_group_same_hotel_fk' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_group_same_hotel_fk
      FOREIGN KEY (hotel_id, group_id) REFERENCES public.rate_plan_groups (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_default_market_same_hotel_fk' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_default_market_same_hotel_fk
      FOREIGN KEY (hotel_id, default_market_id) REFERENCES public.markets (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plans_default_segment_same_hotel_fk' AND conrelid = 'public.rate_plans'::regclass) THEN
    ALTER TABLE public.rate_plans ADD CONSTRAINT rate_plans_default_segment_same_hotel_fk
      FOREIGN KEY (hotel_id, default_segment_id) REFERENCES public.segments (hotel_id, id);
  END IF;
END $$;

-- 3) Many-to-many Price Code <-> Agency (the one-default index is created AFTER
--    the safe backfill in section 9, so the backfill can never violate it) ─────
create table if not exists public.rate_plan_agencies (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  rate_plan_id uuid not null,
  agency_id uuid not null,
  is_default boolean not null default false,
  priority integer not null default 100,
  valid_from date,
  valid_to date,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rate_plan_agencies_unique unique (hotel_id, rate_plan_id, agency_id)
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plan_agencies_plan_same_hotel_fk' AND conrelid = 'public.rate_plan_agencies'::regclass) THEN
    ALTER TABLE public.rate_plan_agencies ADD CONSTRAINT rate_plan_agencies_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, rate_plan_id) REFERENCES public.rate_plans (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'rate_plan_agencies_agency_same_hotel_fk' AND conrelid = 'public.rate_plan_agencies'::regclass) THEN
    ALTER TABLE public.rate_plan_agencies ADD CONSTRAINT rate_plan_agencies_agency_same_hotel_fk
      FOREIGN KEY (hotel_id, agency_id) REFERENCES public.agencies (hotel_id, id) ON DELETE CASCADE;
  END IF;
END $$;

-- 4) Agency commercial profile (1:1 satellite) ────────────────────────────────
create table if not exists public.agency_commercial_profiles (
  agency_id uuid primary key,
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  default_rate_plan_id uuid,
  default_contract_id uuid,
  default_room_type_id uuid,
  default_board_type_id uuid,
  default_rate_type_id uuid,
  default_market_id uuid,
  default_segment_id uuid,
  default_source_id uuid,
  default_nationality text,
  default_reservation_status text,
  default_payer text not null default 'guest',
  default_payment_type text,
  default_currency text,
  default_check_in_time text,
  default_check_out_time text,
  manual_price_default boolean not null default false,
  child_defaults jsonb not null default '{}'::jsonb,
  agency_group text,
  sales_rep text,
  stop_sale_email text,
  invoice_contact text,
  invoice_frequency text,
  invoice_payment_day integer,
  payment_policy text,
  free_accommodation_policy text,
  open_account_active boolean not null default false,
  credit_limit_cents integer,
  total_risk_limit_cents integer,
  upper_risk_limit_cents integer,
  commission_percent numeric(6,3) not null default 0,
  commission_included boolean not null default false,
  quota_warning_mode text,
  default_allotment_ref text,
  allow_public_fallback boolean not null default false,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_commercial_profiles_payer_check check (default_payer in ('guest','agency','company')),
  constraint agency_commercial_profiles_credit_check check (
    (credit_limit_cents is null or credit_limit_cents >= 0)
    and (total_risk_limit_cents is null or total_risk_limit_cents >= 0)
    and (upper_risk_limit_cents is null or upper_risk_limit_cents >= 0)
  )
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_commercial_profiles_agency_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT agency_commercial_profiles_agency_same_hotel_fk
      FOREIGN KEY (hotel_id, agency_id) REFERENCES public.agencies (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_rate_plan_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_rate_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, default_rate_plan_id) REFERENCES public.rate_plans (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_room_type_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_room_type_same_hotel_fk
      FOREIGN KEY (hotel_id, default_room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_board_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_board_same_hotel_fk
      FOREIGN KEY (hotel_id, default_board_type_id) REFERENCES public.board_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_rate_type_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_rate_type_same_hotel_fk
      FOREIGN KEY (hotel_id, default_rate_type_id) REFERENCES public.rate_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_market_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_market_same_hotel_fk
      FOREIGN KEY (hotel_id, default_market_id) REFERENCES public.markets (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_segment_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_segment_same_hotel_fk
      FOREIGN KEY (hotel_id, default_segment_id) REFERENCES public.segments (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_source_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_source_same_hotel_fk
      FOREIGN KEY (hotel_id, default_source_id) REFERENCES public.source_codes (hotel_id, id);
  END IF;
END $$;

-- 5) First-class agency contracts ─────────────────────────────────────────────
create table if not exists public.agency_contracts (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  agency_id uuid not null,
  contract_code text not null,
  contract_name text not null,
  contract_rate_plan_id uuid,
  rate_type_id uuid,
  default_board_type_id uuid,
  default_room_type_id uuid,
  currency text not null default 'EUR',
  market_id uuid,
  nationality text,
  stay_start date not null,
  stay_end date not null,
  sales_start date,
  sales_end date,
  status text not null default 'draft',
  priority integer not null default 100,
  commission_type text not null default 'none',
  commission_value numeric(12,4) not null default 0,
  commission_included boolean not null default false,
  max_commission_cents integer,
  tax_included boolean not null default true,
  vat_included boolean not null default true,
  fixed_price boolean not null default false,
  -- contract rules (task 3.3 / review item 14): weekday masks + numeric limits.
  -- Weekday masks are 7-bit integers, bit (ISO dow 1=Mon .. 7=Sun) set = allowed.
  arrival_weekdays integer,
  departure_weekdays integer,
  stay_weekdays integer,
  closed_to_arrival boolean not null default false,
  closed_to_departure boolean not null default false,
  stop_sell boolean not null default false,
  min_persons integer,
  max_persons integer,
  min_stay integer,
  max_stay integer,
  min_advance_days integer,
  max_advance_days integer,
  release_days integer,
  prepayment_days integer,
  prepayment_percent numeric(6,3),
  cancellation_days integer,
  transaction_date date,
  notes text,
  version integer not null default 1,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint agency_contracts_unique_code unique (hotel_id, contract_code),
  constraint agency_contracts_hotel_id_id_key unique (hotel_id, id),
  constraint agency_contracts_status_check check (status in ('draft','approved','active','inactive','archived')),
  constraint agency_contracts_stay_range_check check (stay_end >= stay_start),
  constraint agency_contracts_commission_type_check check (commission_type in ('none','percent','fixed'))
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_agency_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_agency_same_hotel_fk
      FOREIGN KEY (hotel_id, agency_id) REFERENCES public.agencies (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_rate_plan_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_rate_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, contract_rate_plan_id) REFERENCES public.rate_plans (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_rate_type_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_rate_type_same_hotel_fk
      FOREIGN KEY (hotel_id, rate_type_id) REFERENCES public.rate_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_board_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_board_same_hotel_fk
      FOREIGN KEY (hotel_id, default_board_type_id) REFERENCES public.board_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_room_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_room_same_hotel_fk
      FOREIGN KEY (hotel_id, default_room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_market_same_hotel_fk' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_market_same_hotel_fk
      FOREIGN KEY (hotel_id, market_id) REFERENCES public.markets (hotel_id, id);
  END IF;
END $$;

-- 5a) Normalized contract applicability scopes + strict validation trigger ─────
create table if not exists public.agency_contract_scopes (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  contract_id uuid not null,
  scope_type text not null,
  ref_id uuid,
  ref_text text,
  include boolean not null default true,
  created_at timestamptz not null default now(),
  constraint agency_contract_scopes_type_check check (scope_type in ('market','nationality','room_type','board','rate_type','source','agency'))
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contract_scopes_contract_same_hotel_fk' AND conrelid = 'public.agency_contract_scopes'::regclass) THEN
    ALTER TABLE public.agency_contract_scopes ADD CONSTRAINT agency_contract_scopes_contract_same_hotel_fk
      FOREIGN KEY (hotel_id, contract_id) REFERENCES public.agency_contracts (hotel_id, id) ON DELETE CASCADE;
  END IF;
END $$;

-- A generic ref_id cannot be enforced by a single FK (its table depends on
-- scope_type), so a fail-closed trigger validates: exactly the legal ref column
-- is present, the ref type matches scope_type, and (for id refs) the referenced
-- row exists in the SAME hotel.
create or replace function public.validate_agency_contract_scope()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_table text;
  v_ok boolean;
begin
  if new.scope_type = 'nationality' then
    if new.ref_text is null or length(btrim(new.ref_text)) = 0 then
      raise exception 'commercial_scope_invalid: nationality scope requires ref_text' using errcode = '23514';
    end if;
    if new.ref_id is not null then
      raise exception 'commercial_scope_invalid: nationality scope must not set ref_id' using errcode = '23514';
    end if;
    return new;
  end if;

  -- All other scope types are id-referenced.
  if new.ref_id is null then
    raise exception 'commercial_scope_invalid: % scope requires ref_id', new.scope_type using errcode = '23514';
  end if;
  if new.ref_text is not null then
    raise exception 'commercial_scope_invalid: % scope must not set ref_text', new.scope_type using errcode = '23514';
  end if;
  v_table := case new.scope_type
    when 'market' then 'markets'
    when 'room_type' then 'room_types'
    when 'board' then 'board_types'
    when 'rate_type' then 'rate_types'
    when 'source' then 'source_codes'
    when 'agency' then 'agencies'
  end;
  execute format('select exists (select 1 from public.%I where id = $1 and hotel_id = $2)', v_table)
    into v_ok using new.ref_id, new.hotel_id;
  if not v_ok then
    raise exception 'commercial_scope_invalid: % ref % is not a same-hotel %', new.scope_type, new.ref_id, v_table using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.validate_agency_contract_scope() from public, anon;
drop trigger if exists validate_agency_contract_scope_trg on public.agency_contract_scopes;
create trigger validate_agency_contract_scope_trg
  before insert or update on public.agency_contract_scopes
  for each row execute function public.validate_agency_contract_scope();

-- 6) Contract rate periods (date-ranged occupancy prices) ──────────────────────
--    Occupancy amounts are NULLABLE: NULL = not configured (missing), a real 0
--    is only a legitimate free price when allow_zero_price is set (review item 7).
create table if not exists public.contract_rate_periods (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  contract_id uuid not null,
  rate_plan_id uuid,
  room_type_id uuid not null,
  board_type_id uuid,
  market_id uuid,
  nationality text,
  sales_start date,
  sales_end date,
  stay_start date not null,
  stay_end date not null,
  currency text not null default 'EUR',
  priority integer not null default 100,
  base_occupancy integer,
  single_cents integer,
  double_cents integer,
  triple_cents integer,
  quad_cents integer,
  extra_bed_cents integer,
  extra_adult_cents integer,
  allow_zero_price boolean not null default false,
  zero_price_reason text,
  is_fixed boolean not null default false,
  approval_status text not null default 'draft',
  source text not null default 'manual',
  version integer not null default 1,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contract_rate_periods_stay_range_check check (stay_end >= stay_start),
  constraint contract_rate_periods_approval_check check (approval_status in ('draft','approved','active','archived')),
  constraint contract_rate_periods_cents_check check (
    (single_cents is null or single_cents >= 0) and (double_cents is null or double_cents >= 0)
    and (triple_cents is null or triple_cents >= 0) and (quad_cents is null or quad_cents >= 0)
    and (extra_bed_cents is null or extra_bed_cents >= 0) and (extra_adult_cents is null or extra_adult_cents >= 0)
  )
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_rate_periods_contract_same_hotel_fk' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT contract_rate_periods_contract_same_hotel_fk
      FOREIGN KEY (hotel_id, contract_id) REFERENCES public.agency_contracts (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_rate_periods_room_same_hotel_fk' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT contract_rate_periods_room_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_rate_periods_plan_same_hotel_fk' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT contract_rate_periods_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, rate_plan_id) REFERENCES public.rate_plans (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_rate_periods_board_same_hotel_fk' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT contract_rate_periods_board_same_hotel_fk
      FOREIGN KEY (hotel_id, board_type_id) REFERENCES public.board_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_rate_periods_market_same_hotel_fk' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT contract_rate_periods_market_same_hotel_fk
      FOREIGN KEY (hotel_id, market_id) REFERENCES public.markets (hotel_id, id);
  END IF;
END $$;

-- 7) Contract child-price matrix (ordinal + age band) ──────────────────────────
create table if not exists public.contract_child_price_rules (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  contract_id uuid not null,
  rate_plan_id uuid,
  room_type_id uuid,
  board_type_id uuid,
  age_band_id uuid not null,
  child_ordinal_from integer,
  child_ordinal_to integer,
  single_adult_context boolean not null default false,
  pricing_kind text not null,
  value_cents integer not null default 0,
  percentage numeric(6,3) not null default 0,
  applies_per text not null default 'night',
  board_included boolean not null default false,
  priority integer not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contract_child_pricing_kind_check check (pricing_kind in ('free','fixed','percent_of_base','percent_of_adult','meal_only')),
  constraint contract_child_applies_per_check check (applies_per in ('night','stay')),
  constraint contract_child_value_check check (value_cents >= 0)
);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_child_rules_contract_same_hotel_fk' AND conrelid = 'public.contract_child_price_rules'::regclass) THEN
    ALTER TABLE public.contract_child_price_rules ADD CONSTRAINT contract_child_rules_contract_same_hotel_fk
      FOREIGN KEY (hotel_id, contract_id) REFERENCES public.agency_contracts (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_child_rules_ageband_same_hotel_fk' AND conrelid = 'public.contract_child_price_rules'::regclass) THEN
    ALTER TABLE public.contract_child_price_rules ADD CONSTRAINT contract_child_rules_ageband_same_hotel_fk
      FOREIGN KEY (hotel_id, age_band_id) REFERENCES public.age_bands (hotel_id, id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_child_rules_plan_same_hotel_fk' AND conrelid = 'public.contract_child_price_rules'::regclass) THEN
    ALTER TABLE public.contract_child_price_rules ADD CONSTRAINT contract_child_rules_plan_same_hotel_fk
      FOREIGN KEY (hotel_id, rate_plan_id) REFERENCES public.rate_plans (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_child_rules_room_same_hotel_fk' AND conrelid = 'public.contract_child_price_rules'::regclass) THEN
    ALTER TABLE public.contract_child_price_rules ADD CONSTRAINT contract_child_rules_room_same_hotel_fk
      FOREIGN KEY (hotel_id, room_type_id) REFERENCES public.room_types (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contract_child_rules_board_same_hotel_fk' AND conrelid = 'public.contract_child_price_rules'::regclass) THEN
    ALTER TABLE public.contract_child_price_rules ADD CONSTRAINT contract_child_rules_board_same_hotel_fk
      FOREIGN KEY (hotel_id, board_type_id) REFERENCES public.board_types (hotel_id, id);
  END IF;
END $$;

-- 8) Append-only commercial pricing audit + trusted writer ─────────────────────
create table if not exists public.commercial_pricing_audit (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  entity_type text not null,
  entity_id uuid,
  reservation_id uuid,
  action text not null,
  old_values jsonb,
  new_values jsonb,
  affected_dates jsonb,
  financial_diff_cents integer,
  reason text,
  user_id uuid,
  correlation_key text,
  created_at timestamptz not null default now()
);

-- Audit rows are written ONLY through this trusted function, which stamps
-- user_id = auth.uid() itself (a caller cannot forge another user's id) and
-- requires the caller to hold a commercial role in the target hotel.
create or replace function public.record_commercial_pricing_audit(
  p_hotel_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_reservation_id uuid,
  p_action text,
  p_old jsonb,
  p_new jsonb,
  p_affected_dates jsonb,
  p_financial_diff_cents integer,
  p_reason text,
  p_correlation_key text
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
    raise exception 'commercial_audit_forbidden' using errcode = '42501';
  end if;
  insert into public.commercial_pricing_audit(
    hotel_id, entity_type, entity_id, reservation_id, action,
    old_values, new_values, affected_dates, financial_diff_cents, reason,
    user_id, correlation_key)
  values (
    p_hotel_id, p_entity_type, p_entity_id, p_reservation_id, p_action,
    p_old, p_new, p_affected_dates, p_financial_diff_cents, p_reason,
    auth.uid(), p_correlation_key)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.record_commercial_pricing_audit(uuid,text,uuid,uuid,text,jsonb,jsonb,jsonb,integer,text,text) from public, anon;
grant execute on function public.record_commercial_pricing_audit(uuid,text,uuid,uuid,text,jsonb,jsonb,jsonb,integer,text,text) to authenticated;

-- 9) Backfills (idempotent) ───────────────────────────────────────────────────
-- 9a) Legacy single-agency links become rate_plan_agencies rows. is_default is
--     granted ONLY when an agency has exactly one legacy-linked plan; when
--     several exist, all are backfilled as NON-default and a conflict is
--     recorded for the owner to resolve (never an arbitrary default).
insert into public.rate_plan_agencies (hotel_id, rate_plan_id, agency_id, is_default, priority, active)
select rp.hotel_id, rp.id, rp.agency_id,
       (count(*) over (partition by rp.hotel_id, rp.agency_id) = 1) as is_default,
       100, true
from public.rate_plans rp
where rp.agency_id is not null
  and not exists (
    select 1 from public.rate_plan_agencies l
    where l.hotel_id = rp.hotel_id and l.rate_plan_id = rp.id and l.agency_id = rp.agency_id
  );

-- 9b) Record a configuration conflict for every agency with >1 legacy plan so
--     the owner must pick a default. Guarded so re-runs never duplicate.
insert into public.commercial_pricing_audit (hotel_id, entity_type, entity_id, action, new_values, reason)
select t.hotel_id, 'rate_plan_agencies', t.agency_id, 'backfill_default_conflict',
       jsonb_build_object('agency_id', t.agency_id, 'legacy_plan_count', t.cnt),
       'Multiple legacy agency-linked price codes; owner must select one default.'
from (
  select rp.hotel_id, rp.agency_id, count(*) cnt
  from public.rate_plans rp
  where rp.agency_id is not null
  group by rp.hotel_id, rp.agency_id
  having count(*) > 1
) t
where not exists (
  select 1 from public.commercial_pricing_audit a
  where a.hotel_id = t.hotel_id and a.entity_id = t.agency_id and a.action = 'backfill_default_conflict'
);

-- 9c) Existing plans keep pricing off the hotel daily calendar and their
--     currency; NULL-only backfill keeps this safe to re-run.
update public.rate_plans set price_source = 'hotel_daily' where price_source is null;
update public.rate_plans rp
  set currency = coalesce(rp.currency, (select h.currency from public.hotels h where h.id = rp.hotel_id), 'EUR')
  where rp.currency is null;
-- 9d) Generic (no-agency) plans stay B2C-visible; agency-linked plans do not
--     leak into public search. NULL-only backfill; new plans default visible
--     (an agency link still excludes them from public search via the resolver).
update public.rate_plans set b2c_visible = (agency_id is null) where b2c_visible is null;
alter table public.rate_plans alter column b2c_visible set default true;

-- 9e) NOW create the one-active-default-per-agency partial unique index — after
--     the safe backfill, so it can never be violated by the upgrade.
create unique index if not exists rate_plan_agencies_one_default_per_agency
  on public.rate_plan_agencies (hotel_id, agency_id) where is_default and active;

-- 10) Indexes ─────────────────────────────────────────────────────────────────
create index if not exists rate_plan_groups_hotel_idx on public.rate_plan_groups(hotel_id);
create index if not exists rate_plans_group_id_idx on public.rate_plans(group_id);
create index if not exists rate_plan_agencies_agency_idx on public.rate_plan_agencies(hotel_id, agency_id);
create index if not exists rate_plan_agencies_plan_idx on public.rate_plan_agencies(hotel_id, rate_plan_id);
create index if not exists agency_commercial_profiles_hotel_idx on public.agency_commercial_profiles(hotel_id);
create index if not exists agency_contracts_agency_idx on public.agency_contracts(hotel_id, agency_id);
create index if not exists agency_contracts_status_idx on public.agency_contracts(hotel_id, status);
create index if not exists agency_contracts_stay_idx on public.agency_contracts(hotel_id, stay_start, stay_end);
create index if not exists agency_contract_scopes_contract_idx on public.agency_contract_scopes(hotel_id, contract_id);
create index if not exists contract_rate_periods_lookup_idx on public.contract_rate_periods(hotel_id, contract_id, room_type_id, stay_start, stay_end);
create index if not exists contract_child_rules_contract_idx on public.contract_child_price_rules(hotel_id, contract_id, age_band_id);
create index if not exists commercial_pricing_audit_entity_idx on public.commercial_pricing_audit(hotel_id, entity_type, entity_id);
create index if not exists commercial_pricing_audit_reservation_idx on public.commercial_pricing_audit(hotel_id, reservation_id);

-- 11) updated_at triggers + role-aware fail-closed RLS on the NEW tables ───────
--     select: any hotel member. insert/update/delete: owner/manager only.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'rate_plan_groups','rate_plan_agencies','agency_commercial_profiles',
    'agency_contracts','agency_contract_scopes','contract_rate_periods',
    'contract_child_price_rules'
  ] LOOP
    EXECUTE format('drop trigger if exists set_%I_updated_at on public.%I', t, t);
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='updated_at') THEN
      EXECUTE format('create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    END IF;
    EXECUTE format('alter table public.%I enable row level security', t);
    EXECUTE format('drop policy if exists "%s_select_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_select_member" on public.%I for select to authenticated using (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_insert_manager" on public.%I', t, t);
    EXECUTE format('create policy "%s_insert_manager" on public.%I for insert to authenticated with check (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t, t);
    EXECUTE format('drop policy if exists "%s_update_manager" on public.%I', t, t);
    EXECUTE format('create policy "%s_update_manager" on public.%I for update to authenticated using (public.has_hotel_role(hotel_id, array[''owner'',''manager''])) with check (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t, t);
    EXECUTE format('drop policy if exists "%s_delete_manager" on public.%I', t, t);
    EXECUTE format('create policy "%s_delete_manager" on public.%I for delete to authenticated using (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t, t);
  END LOOP;
END $$;

-- Audit: append-only + no direct member writes. Only owner/manager/accounting
-- may READ; there is NO insert/update/delete policy, so authenticated members
-- cannot forge, edit or delete rows — writes go through the SECURITY DEFINER
-- record_commercial_pricing_audit() only.
alter table public.commercial_pricing_audit enable row level security;
drop policy if exists "commercial_pricing_audit_select" on public.commercial_pricing_audit;
create policy "commercial_pricing_audit_select" on public.commercial_pricing_audit
  for select to authenticated using (public.has_hotel_role(hotel_id, array['owner','manager','accounting']));
drop policy if exists "commercial_pricing_audit_insert" on public.commercial_pricing_audit;

-- 12) Harden the EXISTING rate-engine tables (review item 4): replace the broad
--     "any member can write" policies from 202606200030 with fail-closed
--     owner/manager write policies. Member SELECT is preserved.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['rate_plans','rate_calendar','child_pricing_rules','occupancy_pricing_rules','promotion_rules','tax_rules'] LOOP
    EXECUTE format('drop policy if exists "members can insert %1$s" on public.%1$I', t);
    EXECUTE format('drop policy if exists "members can update %1$s" on public.%1$I', t);
    EXECUTE format('drop policy if exists "members can delete %1$s" on public.%1$I', t);
    EXECUTE format('drop policy if exists "%1$s_insert_manager" on public.%1$I', t);
    EXECUTE format('create policy "%1$s_insert_manager" on public.%1$I for insert to authenticated with check (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t);
    EXECUTE format('drop policy if exists "%1$s_update_manager" on public.%1$I', t);
    EXECUTE format('create policy "%1$s_update_manager" on public.%1$I for update to authenticated using (public.has_hotel_role(hotel_id, array[''owner'',''manager''])) with check (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t);
    EXECUTE format('drop policy if exists "%1$s_delete_manager" on public.%1$I', t);
    EXECUTE format('create policy "%1$s_delete_manager" on public.%1$I for delete to authenticated using (public.has_hotel_role(hotel_id, array[''owner'',''manager'']))', t);
  END LOOP;
END $$;
