-- Setup 04/05/06: Departman Tanımları, Departman Grup Tanımları, Gelir Kodu Tanımları.
-- Adds the department-group master table and brings departments + revenue_codes
-- up to Eptera parity. All new department/revenue columns are nullable or
-- defaulted so existing rows and seeded definitions keep working untouched.

-- ── Department groups (Departman Grup Tanımları) ─────────────────────────────
create table if not exists public.department_groups (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint department_groups_unique_name unique (hotel_id, name),
  -- Composite unique lets departments reference (hotel_id, id) so a department
  -- can only point at a group in its own hotel (see FK below).
  constraint department_groups_hotel_id_id_key unique (hotel_id, id)
);
create index if not exists department_groups_hotel_id_idx on public.department_groups(hotel_id);

-- ── Departments (Departman Tanımları) extra fields ──────────────────────────
alter table public.departments
  add column if not exists department_group_id uuid,
  add column if not exists invoice_name text,
  add column if not exists account_code text,
  add column if not exists extra_code text,
  add column if not exists department_group2 text,
  add column if not exists food_warehouse text,
  add column if not exists beverage_warehouse text,
  add column if not exists pos_display_order integer,
  add column if not exists bkm_id text,
  add column if not exists mobile_pos_active boolean not null default false,
  add column if not exists digital_pos_active boolean not null default false,
  add column if not exists printer_service boolean not null default false,
  add column if not exists cloud_printer boolean not null default false,
  add column if not exists document_number_required boolean not null default false,
  add column if not exists spa_active boolean not null default false,
  add column if not exists golf_active boolean not null default false;

alter table public.departments drop constraint if exists departments_pos_display_order_check;
alter table public.departments add constraint departments_pos_display_order_check check (pos_display_order is null or pos_display_order >= 0);
-- Same-hotel guard: a department's group must belong to the same hotel. A NULL
-- group_id is unconstrained (composite FK, MATCH SIMPLE). Default NO ACTION —
-- deleting an in-use group is caught by deleteOrDeactivateDefinition, which
-- deactivates it instead (works on all Postgres versions).
alter table public.departments drop constraint if exists departments_department_group_same_hotel_fk;
alter table public.departments add constraint departments_department_group_same_hotel_fk foreign key (hotel_id, department_group_id) references public.department_groups(hotel_id, id);
create index if not exists departments_department_group_id_idx on public.departments(department_group_id);

-- ── Revenue codes (Gelir Kodu Tanımları) extra fields ───────────────────────
alter table public.revenue_codes
  add column if not exists extra_code text,
  add column if not exists tax2_percent numeric(6,3),
  add column if not exists tax3_percent numeric(6,3),
  add column if not exists accommodation_tax boolean not null default false,
  add column if not exists discount_allowed boolean not null default true,
  add column if not exists cash_register_type text,
  add column if not exists revenue_main_group text,
  add column if not exists invoice_revenue_group text,
  add column if not exists tax_exemption_code text;

alter table public.revenue_codes drop constraint if exists revenue_codes_tax2_percent_check;
alter table public.revenue_codes add constraint revenue_codes_tax2_percent_check check (tax2_percent is null or (tax2_percent >= 0 and tax2_percent <= 100));
alter table public.revenue_codes drop constraint if exists revenue_codes_tax3_percent_check;
alter table public.revenue_codes add constraint revenue_codes_tax3_percent_check check (tax3_percent is null or (tax3_percent >= 0 and tax3_percent <= 100));

-- ── RLS + updated_at trigger for department_groups ──────────────────────────
drop trigger if exists set_department_groups_updated_at on public.department_groups;
create trigger set_department_groups_updated_at before update on public.department_groups for each row execute function public.set_updated_at();

alter table public.department_groups enable row level security;
drop policy if exists "department_groups_select_member" on public.department_groups;
create policy "department_groups_select_member" on public.department_groups for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "department_groups_insert_member" on public.department_groups;
create policy "department_groups_insert_member" on public.department_groups for insert to authenticated with check (public.is_hotel_member(hotel_id));
drop policy if exists "department_groups_update_member" on public.department_groups;
create policy "department_groups_update_member" on public.department_groups for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "department_groups_delete_member" on public.department_groups;
create policy "department_groups_delete_member" on public.department_groups for delete to authenticated using (public.is_hotel_member(hotel_id));
