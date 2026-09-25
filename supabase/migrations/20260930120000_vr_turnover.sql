-- Ferienwohnungen phase 2: turnover cleaning.
--
-- * vr_properties.cleaner_user_id: the Objekt's default cleaner (a hotel
--   member, usually role housekeeping). New turnover jobs are pre-assigned to
--   them. cleaning_contact: free text for an external cleaning company.
-- * housekeeping_assignments.source: 'vr_turnover' marks jobs the planner
--   created from departures, so a cancelled / moved stay can remove its
--   still-pending job without touching jobs a supervisor added by hand.
--   Jobs live in the existing table: the cleaner works them in "Odalarım"
--   and finishing one sets the apartment clean, unchanged.
--
-- Idempotent.

alter table public.vr_properties add column if not exists cleaner_user_id uuid;
alter table public.vr_properties add column if not exists cleaning_contact text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_cleaner_fk') then
    alter table public.vr_properties add constraint vr_properties_cleaner_fk
      foreign key (cleaner_user_id) references auth.users(id) on delete set null;
  end if;
end $$;

alter table public.housekeeping_assignments add column if not exists source text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'housekeeping_assignments_source_check') then
    alter table public.housekeeping_assignments add constraint housekeeping_assignments_source_check
      check (source is null or source in ('vr_turnover'));
  end if;
end $$;

create index if not exists housekeeping_assignments_source_idx
  on public.housekeeping_assignments (hotel_id, work_date)
  where source is not null;
