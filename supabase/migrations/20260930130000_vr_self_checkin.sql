-- Ferienwohnungen phase 3: self check-in.
--
-- * vr_checkin_links: one secret link per reservation (40 hex chars). The
--   guest opens /checkin/<token> without an account, fills the Austrian
--   registration sheet (Gästeverzeichnis) for every occupant, and the key-box
--   / door code of the Objekt appears only when every card is complete and the
--   arrival is close enough. The public page reads and writes through the
--   server's service-role client after resolving the token; members see the
--   link to copy / e-mail it.
-- * vr_properties.code_reveal_hours: how many hours before the Objekt's
--   check-in time the code becomes visible (default 24).
--
-- Idempotent.

alter table public.vr_properties add column if not exists code_reveal_hours integer not null default 24;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_code_reveal_hours_check') then
    alter table public.vr_properties add constraint vr_properties_code_reveal_hours_check
      check (code_reveal_hours between 0 and 168);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reservations_hotel_id_id_key') then
    alter table public.reservations add constraint reservations_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

create table if not exists public.vr_checkin_links (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null,
  token text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  last_viewed_at timestamptz,
  submitted_at timestamptz,
  constraint vr_checkin_links_token_format check (token ~ '^[0-9a-f]{40}$'),
  constraint vr_checkin_links_token_key unique (token),
  constraint vr_checkin_links_one_per_reservation unique (hotel_id, reservation_id)
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_checkin_links_reservation_fk') then
    alter table public.vr_checkin_links add constraint vr_checkin_links_reservation_fk
      foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id) on delete cascade;
  end if;
end $$;

alter table public.vr_checkin_links enable row level security;
drop policy if exists "vr_checkin_links_select_member" on public.vr_checkin_links;
create policy "vr_checkin_links_select_member" on public.vr_checkin_links
  for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "vr_checkin_links_write_front" on public.vr_checkin_links;
create policy "vr_checkin_links_write_front" on public.vr_checkin_links
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));
grant select, insert, update, delete on public.vr_checkin_links to authenticated;
