-- Reservation classification & rules master data.
-- Markets, segment groups, segments, source codes, reasons, cancellation &
-- option rules. All hotel-scoped with the same RLS/trigger pattern as the other
-- definition tables (see 202606200006_phase_9_definitions.sql).

-- ── Markets ─────────────────────────────────────────────────────────────────
create table if not exists public.markets (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint markets_unique_code unique (hotel_id, code)
);

-- ── Segment groups ──────────────────────────────────────────────────────────
create table if not exists public.segment_groups (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint segment_groups_unique_name unique (hotel_id, name),
  constraint segment_groups_hotel_id_id_key unique (hotel_id, id)
);

-- ── Segments (belong to a segment group, same hotel enforced by composite FK) ─
create table if not exists public.segments (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  segment_group_id uuid,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint segments_unique_code unique (hotel_id, code),
  -- Same-hotel guard (composite FK). A NULL group is unconstrained; default
  -- NO ACTION so deleting an in-use group deactivates it via the app fallback
  -- instead of failing — and avoids Postgres-15-only SET NULL (col) syntax.
  constraint segments_group_same_hotel_fk foreign key (hotel_id, segment_group_id)
    references public.segment_groups(hotel_id, id)
);
create index if not exists segments_segment_group_id_idx on public.segments(segment_group_id);

-- ── Source codes ────────────────────────────────────────────────────────────
create table if not exists public.source_codes (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  category text not null default 'other',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint source_codes_unique_code unique (hotel_id, code),
  constraint source_codes_category_check check (category in ('direct','agency','ota','walk_in','corporate','other'))
);

-- ── Reasons (typed so reservation "reason required" toggles can filter) ───────
create table if not exists public.reasons (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  reason_type text not null default 'other',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reasons_unique_code unique (hotel_id, code),
  constraint reasons_type_check check (reason_type in ('cancellation','room_change','upgrade','downgrade','late_checkout','early_checkout','no_show','queue','discount','other'))
);
create index if not exists reasons_reason_type_idx on public.reasons(hotel_id, reason_type);

-- ── Cancellation & option rules ─────────────────────────────────────────────
create table if not exists public.cancellation_rules (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  code text not null,
  name text not null,
  days_before_arrival integer,
  penalty_type text not null default 'none',
  penalty_value numeric(12,2),
  option_days integer,
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cancellation_rules_unique_code unique (hotel_id, code),
  constraint cancellation_rules_penalty_type_check check (penalty_type in ('none','first_night','percentage','full','fixed')),
  constraint cancellation_rules_days_check check (days_before_arrival is null or days_before_arrival >= 0),
  constraint cancellation_rules_option_days_check check (option_days is null or option_days >= 0),
  constraint cancellation_rules_penalty_value_check check (penalty_value is null or penalty_value >= 0)
);

-- ── Indexes + RLS + updated_at triggers (shared pattern) ────────────────────
create index if not exists markets_hotel_id_idx on public.markets(hotel_id);
create index if not exists segment_groups_hotel_id_idx on public.segment_groups(hotel_id);
create index if not exists segments_hotel_id_idx on public.segments(hotel_id);
create index if not exists source_codes_hotel_id_idx on public.source_codes(hotel_id);
create index if not exists reasons_hotel_id_idx on public.reasons(hotel_id);
create index if not exists cancellation_rules_hotel_id_idx on public.cancellation_rules(hotel_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['markets','segment_groups','segments','source_codes','reasons','cancellation_rules'] LOOP
    EXECUTE format('drop trigger if exists set_%I_updated_at on public.%I', t, t);
    EXECUTE format('create trigger set_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
    EXECUTE format('alter table public.%I enable row level security', t);
    EXECUTE format('drop policy if exists "%s_select_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_select_member" on public.%I for select to authenticated using (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_insert_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_insert_member" on public.%I for insert to authenticated with check (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_update_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_update_member" on public.%I for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id))', t, t);
    EXECUTE format('drop policy if exists "%s_delete_member" on public.%I', t, t);
    EXECUTE format('create policy "%s_delete_member" on public.%I for delete to authenticated using (public.is_hotel_member(hotel_id))', t, t);
  END LOOP;
END $$;
