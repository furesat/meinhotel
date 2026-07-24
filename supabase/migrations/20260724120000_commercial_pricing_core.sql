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
  -- A contract that has been (or still is) commercially usable must carry a
  -- price code: approved / active / inactive. `draft` may omit it because the
  -- code has not been chosen yet, and `archived` may omit it because an
  -- unfinished draft can legitimately be archived before a code was assigned —
  -- exactly the same rule the transition trigger enforces.
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_active_requires_rate_plan' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts DROP CONSTRAINT agency_contracts_active_requires_rate_plan;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'agency_contracts_usable_requires_rate_plan' AND conrelid = 'public.agency_contracts'::regclass) THEN
    ALTER TABLE public.agency_contracts ADD CONSTRAINT agency_contracts_usable_requires_rate_plan
      CHECK (status IN ('draft','archived') OR contract_rate_plan_id IS NOT NULL);
  END IF;
END $$;

-- 5-fk) Review item 2: the agency profile's default_contract_id now that
-- agency_contracts exists — same-hotel composite FK PLUS a trigger enforcing the
-- contract belongs to the profile's OWN agency (A must not select B's contract).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'acp_default_contract_same_hotel_fk' AND conrelid = 'public.agency_commercial_profiles'::regclass) THEN
    ALTER TABLE public.agency_commercial_profiles ADD CONSTRAINT acp_default_contract_same_hotel_fk
      FOREIGN KEY (hotel_id, default_contract_id) REFERENCES public.agency_contracts (hotel_id, id);
  END IF;
END $$;

create or replace function public.validate_agency_profile_default_contract()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_contract_agency uuid;
begin
  if new.default_contract_id is null then return new; end if;
  select agency_id into v_contract_agency
    from public.agency_contracts
    where id = new.default_contract_id and hotel_id = new.hotel_id;
  if v_contract_agency is null then
    raise exception 'default_contract_not_in_hotel' using errcode = '23514';
  end if;
  if v_contract_agency <> new.agency_id then
    raise exception 'default_contract_wrong_agency' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.validate_agency_profile_default_contract() from public, anon;
drop trigger if exists validate_agency_profile_default_contract_trg on public.agency_commercial_profiles;
create trigger validate_agency_profile_default_contract_trg
  before insert or update on public.agency_commercial_profiles
  for each row execute function public.validate_agency_profile_default_contract();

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

-- 6-zero) Review item 5: an authorised zero price needs a reason + approver +
-- approval time; an actual 0 occupancy amount is rejected unless allow_zero_price.
alter table public.contract_rate_periods
  add column if not exists zero_price_approved_by uuid,
  add column if not exists zero_price_approved_at timestamptz;
-- The approver must be a real account: a successful approval can never carry a
-- dangling actor id. `on delete restrict` (the default NO ACTION) keeps the
-- financial approval trail intact if the user row is ever removed — matching the
-- repository's existing `references auth.users(id)` convention for accountable
-- actors (invoices.issued_by, payments.created_by).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crp_zero_price_approved_by_fkey' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT crp_zero_price_approved_by_fkey
      FOREIGN KEY (zero_price_approved_by) REFERENCES auth.users(id);
  END IF;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crp_zero_price_approval_check' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT crp_zero_price_approval_check CHECK (
      allow_zero_price = false OR (
        zero_price_reason IS NOT NULL AND length(btrim(zero_price_reason)) > 0
        AND zero_price_approved_by IS NOT NULL AND zero_price_approved_at IS NOT NULL
      )
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crp_zero_amount_requires_approval' AND conrelid = 'public.contract_rate_periods'::regclass) THEN
    ALTER TABLE public.contract_rate_periods ADD CONSTRAINT crp_zero_amount_requires_approval CHECK (
      allow_zero_price = true OR (
        coalesce(single_cents, 1) <> 0 AND coalesce(double_cents, 1) <> 0
        AND coalesce(triple_cents, 1) <> 0 AND coalesce(quad_cents, 1) <> 0
        AND coalesce(extra_bed_cents, 1) <> 0 AND coalesce(extra_adult_cents, 1) <> 0
      )
    );
  END IF;
END $$;

-- Zero-price approval is SERVER-STAMPED (review round 4, item 3). The caller may
-- never supply zero_price_approved_by / _at: on the false→true transition the
-- trigger requires owner/manager plus a non-empty reason, then stamps the
-- approver from auth.uid() and the time from clock_timestamp(), overwriting any
-- forged metadata. While it stays true the original approval is preserved
-- verbatim. When it goes false, reason + approver + time are cleared.
-- A context without an accountable actor (bare service role, auth.uid() null)
-- cannot approve a zero price at all.
create or replace function public.enforce_zero_price_approval()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_newly_approved boolean;
begin
  if new.allow_zero_price is true then
    v_newly_approved := (tg_op = 'INSERT') or (old.allow_zero_price is not true);
    if v_newly_approved then
      if not public.has_hotel_role(new.hotel_id, array['owner','manager']) then
        raise exception 'zero_price_approval_forbidden' using errcode = '42501';
      end if;
      if auth.uid() is null then
        raise exception 'zero_price_actor_required' using errcode = '42501';
      end if;
      if new.zero_price_reason is null or length(btrim(new.zero_price_reason)) = 0 then
        raise exception 'zero_price_reason_required' using errcode = '23514';
      end if;
      new.zero_price_approved_by := auth.uid();          -- ignore/overwrite forged value
      new.zero_price_approved_at := clock_timestamp();
    else
      new.zero_price_approved_by := old.zero_price_approved_by; -- immutable while approved
      new.zero_price_approved_at := old.zero_price_approved_at;
    end if;
  else
    new.zero_price_reason := null;
    new.zero_price_approved_by := null;
    new.zero_price_approved_at := null;
  end if;
  return new;
end $$;
revoke all on function public.enforce_zero_price_approval() from public, anon;
drop trigger if exists clear_zero_price_metadata_trg on public.contract_rate_periods;
drop trigger if exists enforce_zero_price_approval_trg on public.contract_rate_periods;
create trigger enforce_zero_price_approval_trg
  before insert or update on public.contract_rate_periods
  for each row execute function public.enforce_zero_price_approval();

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

-- INTERNAL trusted writer. It is NOT executable by authenticated users — only
-- by trusted commercial-mutation RPCs (which run as the function owner) or by
-- the service role. It stamps user_id = auth.uid() (a caller cannot forge
-- another user's id), whitelists entity_type, and validates that entity_id and
-- reservation_id belong to p_hotel_id, so a wrapper cannot manufacture a
-- cross-hotel or dangling audit row. It also requires the acting user to hold
-- owner/manager in the hotel, so front_office/accounting cannot fabricate
-- contract / price-code / financial-change audit events.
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
declare v_id uuid; v_table text; v_ok boolean;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'commercial_audit_forbidden' using errcode = '42501';
  end if;
  v_table := case p_entity_type
    when 'agency_contract' then 'agency_contracts'
    when 'rate_plan' then 'rate_plans'
    when 'contract_rate_period' then 'contract_rate_periods'
    when 'contract_child_price_rule' then 'contract_child_price_rules'
    when 'agency' then 'agencies'
    when 'reservation_pricing' then 'reservation_pricing'
    else null
  end;
  if v_table is null then
    raise exception 'commercial_audit_invalid_entity_type: %', p_entity_type using errcode = '23514';
  end if;
  if p_entity_id is not null then
    execute format('select exists (select 1 from public.%I where id = $1 and hotel_id = $2)', v_table)
      into v_ok using p_entity_id, p_hotel_id;
    if not v_ok then
      raise exception 'commercial_audit_entity_not_in_hotel' using errcode = '23514';
    end if;
  end if;
  if p_reservation_id is not null then
    select exists (select 1 from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id) into v_ok;
    if not v_ok then
      raise exception 'commercial_audit_reservation_not_in_hotel' using errcode = '23514';
    end if;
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
-- Internal: WRAPPER-ONLY. No EXECUTE is granted to any role — not PUBLIC, not
-- anon, not authenticated, and deliberately NOT service_role either: the body
-- gates on has_hotel_role(), which resolves auth.uid(), so a service-role caller
-- with no user identity would always fail that check. Granting it would only
-- advertise a path that cannot work. The only callers are trusted functions
-- owned by the same role (wrappers and triggers below), which reach it via
-- ownership rather than a grant. If an administrative import path is ever
-- needed it must be designed separately with an explicit accountable actor.
revoke all on function public.record_commercial_pricing_audit(uuid,text,uuid,uuid,text,jsonb,jsonb,jsonb,integer,text,text) from public, anon, authenticated, service_role;

-- 8a) Review item 4: canonical, audited contract status transitions ───────────
-- Every status change — whether it comes from a trusted RPC or a direct
-- owner/manager UPDATE — passes this trigger. It validates the transition
-- against the canonical state machine and writes EXACTLY ONE audit row per
-- successful change through the internal helper. A rejected transition raises,
-- so the UPDATE rolls back and no audit row is written.
--
-- Canonical transitions:
--   draft     → approved | archived
--   approved  → active   | archived
--   active    → inactive
--   inactive  → active (only while the stay window is still valid) | archived
--   archived  → (terminal)
create or replace function public.enforce_agency_contract_status_transition()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_allowed boolean;
begin
  if new.status is not distinct from old.status then
    return new; -- no status change → nothing to validate or audit
  end if;
  v_allowed := case
    when old.status = 'draft'    and new.status in ('approved','archived') then true
    when old.status = 'approved' and new.status in ('active','archived')   then true
    when old.status = 'active'   and new.status = 'inactive'               then true
    when old.status = 'inactive' and new.status = 'archived'               then true
    -- reactivation only while the contract's stay window has not fully expired
    when old.status = 'inactive' and new.status = 'active' and new.stay_end >= current_date then true
    else false
  end;
  if not v_allowed then
    raise exception 'contract_status_transition_invalid: % -> %', old.status, new.status using errcode = '23514';
  end if;
  -- Same rule as the CHECK constraint: draft and archived may omit the price
  -- code (an unfinished draft can be archived), every usable status requires it.
  if new.status not in ('draft','archived') and new.contract_rate_plan_id is null then
    raise exception 'contract_requires_rate_plan' using errcode = '23514';
  end if;
  -- Audit the transition. The helper re-checks owner/manager + hotel scope, so a
  -- caller without an accountable identity (e.g. a bare service-role connection)
  -- cannot move a contract's status at all.
  perform public.record_commercial_pricing_audit(
    new.hotel_id, 'agency_contract', new.id, null, 'status_change',
    jsonb_build_object('status', old.status),
    jsonb_build_object('status', new.status),
    null, null, nullif(current_setting('app.contract_status_reason', true), ''), null);
  return new;
end $$;
revoke all on function public.enforce_agency_contract_status_transition() from public, anon;
drop trigger if exists enforce_agency_contract_status_transition_trg on public.agency_contracts;
create trigger enforce_agency_contract_status_transition_trg
  before update on public.agency_contracts
  for each row execute function public.enforce_agency_contract_status_transition();

-- Trusted commercial mutation: approve a draft contract. Owner/manager only,
-- hotel-scoped, requires a linked price code, idempotent when already approved.
-- The audit row is written by the transition trigger (exactly once).
create or replace function public.approve_agency_contract(
  p_hotel_id uuid,
  p_contract_id uuid,
  p_reason text default null
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_rate_plan uuid; v_status text;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'contract_approve_forbidden' using errcode = '42501';
  end if;
  select c.contract_rate_plan_id, c.status
    into v_rate_plan, v_status
    from public.agency_contracts c
    where c.id = p_contract_id and c.hotel_id = p_hotel_id;
  if v_status is null then
    raise exception 'contract_not_found_in_hotel' using errcode = '23514';
  end if;
  if v_status = 'approved' then
    return p_contract_id; -- idempotent: no second transition, no second audit row
  end if;
  if v_status <> 'draft' then
    -- active / inactive / archived must never be silently downgraded to approved
    raise exception 'contract_status_transition_invalid: % -> approved', v_status using errcode = '23514';
  end if;
  if v_rate_plan is null then
    raise exception 'contract_requires_rate_plan' using errcode = '23514';
  end if;
  perform set_config('app.contract_status_reason', coalesce(p_reason, ''), true);
  update public.agency_contracts set status = 'approved', updated_by = auth.uid()
    where id = p_contract_id and hotel_id = p_hotel_id;
  perform set_config('app.contract_status_reason', '', true);
  return p_contract_id;
end $$;
revoke all on function public.approve_agency_contract(uuid,uuid,text) from public, anon;
grant execute on function public.approve_agency_contract(uuid,uuid,text) to authenticated;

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
  FOREACH t IN ARRAY ARRAY['rate_plans','rate_calendar','child_pricing_rules','occupancy_pricing_rules','promotion_rules','tax_rules','age_bands'] LOOP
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

-- 13) Review item 4: lock down seed_rate_demo_data. It is SECURITY DEFINER and
-- rewrites hotel currency/timezone, room types, age bands, rate plans, calendar
-- rates, child prices and tax rules, bypassing RLS. Remove authenticated EXECUTE
-- entirely so no member (staff/front_office/accounting/manager) can drive pricing
-- mutations through it — reserve it for service/admin setup only.
DO $$
BEGIN
  IF to_regprocedure('public.seed_rate_demo_data(uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.seed_rate_demo_data(uuid) FROM public, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.seed_rate_demo_data(uuid) TO service_role;
  END IF;
END $$;

-- 14) Atomic + IDEMPOTENT reservation-invoice creation.
--
-- Header and items are persisted in ONE transaction: any failure rolls the
-- whole thing back, so no orphan header and no partial items remain.
--
-- Every financial value is validated server-side BEFORE any narrowing cast, and
-- `line_gross_cents` is RECOMPUTED as round(quantity * unit_price) in numeric —
-- the same half-away-from-zero semantics as lib/invoices/money.ts. A submitted
-- line total is never trusted; a mismatch is rejected.
--
-- Operation-level idempotency reuses the repository's canonical financial
-- registry (pms_txn_idem_claim / pms_txn_idem_complete): the caller supplies a
-- stable key, a repeat returns the ORIGINAL invoice id with replay=true, a
-- concurrent duplicate is serialized by the advisory lock so exactly one invoice
-- is created, and the same key with a materially different payload raises
-- folio_idempotency_conflict. A failed transaction rolls the pending claim back,
-- so a later retry with the same key still succeeds (the repository's existing
-- recovery semantics — no stale "completed" record is left behind).
--
-- CURRENCY POLICY: a reservation invoice is always issued in the hotel's own
-- currency. The RPC therefore requires header.currency to equal hotels.currency
-- rather than accepting any regex-valid ISO code. Foreign-currency billing is
-- not part of this workflow; the commercial resolver keeps the foreign amounts
-- in the pricing snapshot instead.
--
-- NEGATIVE LINES: only `accommodation` may carry a negative unit price, because
-- that is the existing canonical representation of a promotion/discount row
-- (see server/actions/invoices.ts). city_tax, food and extra must be >= 0 so a
-- negative amount can never masquerade as an ordinary charge.
drop function if exists public.create_reservation_invoice_atomic(uuid,uuid,jsonb,jsonb);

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
      if v_key not in ('description','kind','quantity','unit_price_gross_cents','tax_rate_percent','line_gross_cents','sort_order') then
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
    if v_unit < 0 and v_kind <> 'accommodation' then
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
      unit_price_gross_cents, tax_rate_percent, line_gross_cents, sort_order)
    values (
      v_invoice_id, p_hotel_id, v_item->>'description', v_item->>'kind', v_qty,
      v_unit::integer, v_tax, v_line::integer, v_sort::integer);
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
