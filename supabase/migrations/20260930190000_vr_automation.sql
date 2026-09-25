-- Ferienwohnungen phase 10: automations.
--
-- * vr_properties.auto_checkin_days: e-mail the self check-in link N days
--   before arrival (null = off). The link's sent_at makes it once per stay.
-- * vr_properties.owner_statement_auto: e-mail last month's owner statement
--   at the start of each month; vr_notification_log (kind 'owner_statement')
--   makes it once per owner and month.
--
-- Idempotent.

alter table public.vr_properties add column if not exists auto_checkin_days integer;
alter table public.vr_properties add column if not exists owner_statement_auto boolean not null default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_auto_checkin_days_check') then
    alter table public.vr_properties add constraint vr_properties_auto_checkin_days_check
      check (auto_checkin_days is null or auto_checkin_days between 0 and 30);
  end if;
  if exists (
    select 1 from pg_constraint
    where conname = 'vr_notification_log_kind_check'
      and pg_get_constraintdef(oid) not like '%owner_statement%'
  ) then
    alter table public.vr_notification_log drop constraint vr_notification_log_kind_check;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'vr_notification_log_kind_check') then
    alter table public.vr_notification_log add constraint vr_notification_log_kind_check
      check (kind in ('cleaning_digest', 'owner_statement'));
  end if;
end $$;
