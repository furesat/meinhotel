-- Night audit (gün sonu) — one row per closed business date.
--
-- The hotel's business ("program") date is derived from this table: the day
-- after the latest completed audit (or the calendar day when none exists). The
-- unique (hotel_id, business_date) key doubles as the run lock: two receptionists
-- starting the same audit cannot both create the row. Rows are an audit trail —
-- there is deliberately no delete policy.
--
-- Idempotent: safe to run more than once.

create table if not exists public.night_audits (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  business_date date not null,
  status text not null default 'running',
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  performed_by uuid references auth.users(id),
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'night_audits_hotel_date_key') then
    alter table public.night_audits add constraint night_audits_hotel_date_key unique (hotel_id, business_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'night_audits_hotel_id_id_key') then
    alter table public.night_audits add constraint night_audits_hotel_id_id_key unique (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'night_audits_status_check') then
    alter table public.night_audits add constraint night_audits_status_check check (status in ('running', 'completed'));
  end if;
end $$;

create index if not exists night_audits_hotel_completed_idx
  on public.night_audits (hotel_id, business_date desc) where status = 'completed';

drop trigger if exists set_night_audits_updated_at on public.night_audits;
create trigger set_night_audits_updated_at before update on public.night_audits
  for each row execute function public.set_updated_at();

alter table public.night_audits enable row level security;

-- Every member may see the business date and the audit history.
drop policy if exists "night_audits_select_member" on public.night_audits;
create policy "night_audits_select_member" on public.night_audits
  for select to authenticated using (public.is_hotel_member(hotel_id));

-- Only the roles that may run the audit (mirrors PERMISSION_MATRIX["night_audit.run"]).
drop policy if exists "night_audits_insert_runner" on public.night_audits;
create policy "night_audits_insert_runner" on public.night_audits
  for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));

drop policy if exists "night_audits_update_runner" on public.night_audits;
create policy "night_audits_update_runner" on public.night_audits
  for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));

grant select, insert, update on public.night_audits to authenticated;

-- ── Arrival guard: no check-in / no-show before the arrival day ──────────────
-- Every check-in path (single, bulk, reception quick form, website) ends in an
-- UPDATE of reservations.status, so one trigger closes them all. The "day" is
-- the hotel's own calendar day in its time zone. Before this guard a stay for
-- next week could be checked in today, which put the room night, the police
-- list and the occupancy on the wrong date.
create or replace function public.pms_assert_arrival_due()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
  v_today date;
begin
  if new.status is distinct from old.status and new.status in ('checked_in', 'no_show') then
    select timezone into v_tz from public.hotels where id = new.hotel_id;
    begin
      v_today := (now() at time zone coalesce(nullif(v_tz, ''), 'UTC'))::date;
    exception when others then
      v_today := current_date;
    end;
    if new.check_in > v_today then
      raise exception 'pms_arrival_not_due' using errcode = 'PT434', detail = new.status;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reservations_arrival_due_guard on public.reservations;
create trigger reservations_arrival_due_guard
  before update of status on public.reservations
  for each row execute function public.pms_assert_arrival_due();
