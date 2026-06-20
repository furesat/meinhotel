-- Phase 6: professional PMS guest profile fields.
-- Keeps tenant isolation on public.guests through existing hotel_id + RLS policies.

alter table public.guests
  add column if not exists gender text,
  add column if not exists language text,
  add column if not exists vip boolean not null default false,
  add column if not exists blacklist boolean not null default false,
  add column if not exists marketing_consent boolean not null default false,
  add column if not exists secondary_phone text,
  add column if not exists document_type text,
  add column if not exists document_number text,
  add column if not exists document_issued_by text,
  add column if not exists document_expiry_date date,
  add column if not exists place_of_birth text,
  add column if not exists company_name text,
  add column if not exists tax_id text,
  add column if not exists billing_address text,
  add column if not exists room_preference text,
  add column if not exists bed_preference text,
  add column if not exists smoking_preference text,
  add column if not exists allergy_notes text,
  add column if not exists special_requests text,
  add column if not exists internal_warning text;

alter table public.guests
  drop constraint if exists guests_gender_check,
  add constraint guests_gender_check check (gender is null or gender in ('female', 'male', 'diverse', 'not_specified'));

alter table public.guests
  drop constraint if exists guests_smoking_preference_check,
  add constraint guests_smoking_preference_check check (smoking_preference is null or smoking_preference in ('non_smoking', 'smoking', 'no_preference'));

create index if not exists guests_hotel_id_email_idx on public.guests(hotel_id, email);
create index if not exists guests_hotel_id_phone_idx on public.guests(hotel_id, phone);
create index if not exists guests_hotel_id_document_number_idx on public.guests(hotel_id, document_number);
create index if not exists guests_hotel_id_company_name_idx on public.guests(hotel_id, company_name);
create index if not exists guests_hotel_id_vip_idx on public.guests(hotel_id, vip);
create index if not exists guests_hotel_id_blacklist_idx on public.guests(hotel_id, blacklist);
create index if not exists guests_hotel_id_date_of_birth_idx on public.guests(hotel_id, date_of_birth);
