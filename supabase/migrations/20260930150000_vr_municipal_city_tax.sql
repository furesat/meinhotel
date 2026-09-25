-- Ferienwohnungen phase 5: Ortstaxe per municipality.
--
-- Apartments in another municipality than the hotel pay THAT municipality's
-- Ortstaxe / Nächtigungsabgabe. vr_properties already had city_tax_cents (per
-- person and night); Vienna and a few others charge a percentage of the net
-- accommodation price instead, so the Objekt gets the same two modes as the
-- hotel policy. Invoices and the Gästeverzeichnis read these.
--
-- Idempotent.

alter table public.vr_properties add column if not exists city_tax_mode text not null default 'per_person_night';
alter table public.vr_properties add column if not exists city_tax_percent numeric(5,2);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_city_tax_mode_check') then
    alter table public.vr_properties add constraint vr_properties_city_tax_mode_check
      check (city_tax_mode in ('per_person_night', 'percent_of_accommodation'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_city_tax_percent_check') then
    alter table public.vr_properties add constraint vr_properties_city_tax_percent_check
      check (city_tax_percent is null or (city_tax_percent >= 0 and city_tax_percent <= 100));
  end if;
end $$;
