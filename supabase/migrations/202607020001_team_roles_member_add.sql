-- Team management: extended member role catalog and owner-driven member
-- addition by email.
--
-- Role enforcement today: 'owner' manages settings and the team (server
-- actions gate on it); every other role is operational staff. The wider
-- catalog is stored now so shifts/reports can attribute work per role and a
-- finer permission matrix can build on it later without a data migration.

alter table public.hotel_members drop constraint if exists hotel_members_role_check;
alter table public.hotel_members add constraint hotel_members_role_check
  check (role in ('owner', 'manager', 'front_office', 'housekeeping', 'accounting', 'staff'));

-- Members can only be added through this SECURITY DEFINER function: there is
-- intentionally no INSERT policy on hotel_members for authenticated clients.
-- The target user must already have an account (sign-up stays self-service);
-- e-mail invitations for not-yet-registered users are a later phase.
create or replace function public.add_hotel_member_by_email(
  target_hotel_id uuid,
  member_email text,
  member_role text default 'staff'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  target_user_id uuid;
  member_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;

  if not exists (
    select 1
    from public.hotel_members hm
    where hm.hotel_id = target_hotel_id
      and hm.user_id = current_user_id
      and hm.role = 'owner'
  ) then
    raise exception 'Only hotel owners can add members' using errcode = '42501';
  end if;

  if member_role not in ('owner', 'manager', 'front_office', 'housekeeping', 'accounting', 'staff') then
    raise exception 'Invalid member role' using errcode = '22023';
  end if;

  select u.id into target_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(member_email))
  limit 1;

  if target_user_id is null then
    raise exception 'No registered user found for this email. Ask them to sign up first.' using errcode = '22023';
  end if;

  insert into public.hotel_members (hotel_id, user_id, role)
  values (target_hotel_id, target_user_id, member_role)
  on conflict (hotel_id, user_id) do update set role = excluded.role
  returning id into member_id;

  return member_id;
end;
$$;

revoke all on function public.add_hotel_member_by_email(uuid, text, text) from public;
grant execute on function public.add_hotel_member_by_email(uuid, text, text) to authenticated;
