-- Global system error logging for UI/API/state failures.

create table if not exists public.system_error_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references auth.users(id) on delete set null,
  error_type text not null,
  message text not null,
  stack_trace text,
  component_context text,
  created_at timestamptz not null default now(),
  constraint system_error_logs_error_type_check check (char_length(btrim(error_type)) between 1 and 64)
);

create index if not exists system_error_logs_created_at_idx on public.system_error_logs(created_at desc);
create index if not exists system_error_logs_user_id_idx on public.system_error_logs(user_id);
create index if not exists system_error_logs_error_type_idx on public.system_error_logs(error_type);

alter table public.system_error_logs enable row level security;

-- Enterprise operators (owner/staff membership) can inspect the global log stream.
drop policy if exists "Members can read system error logs" on public.system_error_logs;
create policy "Members can read system error logs"
on public.system_error_logs
for select
to authenticated
using (
  exists (
    select 1
    from public.hotel_members hm
    where hm.user_id = auth.uid()
      and hm.role in ('owner', 'staff')
  )
);

-- No direct anon/authenticated INSERT policy is created. The service role can insert by
-- bypassing RLS, and app clients use the audited SECURITY DEFINER RPC below.
create or replace function public.log_system_error(
  p_error_type text,
  p_message text,
  p_stack_trace text default null,
  p_component_context text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_log_id uuid;
begin
  if nullif(btrim(coalesce(p_error_type, '')), '') is null then
    raise exception 'error_type is required' using errcode = '22023';
  end if;

  insert into public.system_error_logs (
    user_id,
    error_type,
    message,
    stack_trace,
    component_context
  ) values (
    auth.uid(),
    left(btrim(p_error_type), 64),
    left(coalesce(p_message, 'Unknown system error'), 4000),
    nullif(left(coalesce(p_stack_trace, ''), 12000), ''),
    nullif(left(coalesce(p_component_context, ''), 255), '')
  )
  returning id into new_log_id;

  return new_log_id;
end;
$$;

grant execute on function public.log_system_error(text, text, text, text) to anon, authenticated;
