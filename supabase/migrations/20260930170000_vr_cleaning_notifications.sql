-- Ferienwohnungen phase 8: cleaning e-mails.
--
-- * vr_properties.cleaning_email: an external cleaning company without a PMS
--   login still gets the Objekt's jobs by e-mail (members get theirs at their
--   login address).
-- * vr_notification_log: which scheduled e-mail went to whom for which day,
--   so the every-15-minutes job sends the evening digest exactly once.
--   Written by the server's service-role job; members may read it.
--
-- Idempotent.

alter table public.vr_properties add column if not exists cleaning_email text;

create table if not exists public.vr_notification_log (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  kind text not null,
  recipient text not null,
  ref_date date not null,
  sent_at timestamptz not null default now(),
  constraint vr_notification_log_kind_check check (kind in ('cleaning_digest')),
  constraint vr_notification_log_once unique (hotel_id, kind, recipient, ref_date)
);

alter table public.vr_notification_log enable row level security;
drop policy if exists "vr_notification_log_select_member" on public.vr_notification_log;
create policy "vr_notification_log_select_member" on public.vr_notification_log
  for select to authenticated using (public.is_hotel_member(hotel_id));
grant select on public.vr_notification_log to authenticated;
