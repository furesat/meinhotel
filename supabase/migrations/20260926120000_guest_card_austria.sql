-- Austrian guest register (Gästeverzeichnis) fields.
--
-- A foreign registering guest must be recorded with the travel document's
-- type, number, ISSUE DATE and ISSUING AUTHORITY / state (Meldegesetz 1991
-- §10, Gästeverzeichnis-Verordnung). The card had type and number only; the
-- guest profile had the authority but no issue date.
--
-- Idempotent: safe to run more than once.

alter table public.guest_cards add column if not exists document_issue_date date;
alter table public.guest_cards add column if not exists document_issued_by text;
alter table public.guests add column if not exists document_issue_date date;
