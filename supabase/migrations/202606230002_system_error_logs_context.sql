-- Add navigation context to system health logs so incidents identify the exact
-- PMS link/menu where the failure happened.

alter table public.system_error_logs
  add column if not exists page_url text,
  add column if not exists route_path text,
  add column if not exists menu_context text,
  add column if not exists user_agent text;

create index if not exists system_error_logs_route_path_idx on public.system_error_logs(route_path);
create index if not exists system_error_logs_menu_context_idx on public.system_error_logs(menu_context);

create or replace function public.log_system_error(
  p_error_type text,
  p_message text,
  p_stack_trace text default null,
  p_component_context text default null,
  p_page_url text default null,
  p_route_path text default null,
  p_menu_context text default null,
  p_user_agent text default null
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
    component_context,
    page_url,
    route_path,
    menu_context,
    user_agent
  ) values (
    auth.uid(),
    left(btrim(p_error_type), 64),
    left(coalesce(p_message, 'Unknown system error'), 4000),
    nullif(left(coalesce(p_stack_trace, ''), 12000), ''),
    nullif(left(coalesce(p_component_context, ''), 255), ''),
    nullif(left(coalesce(p_page_url, ''), 2048), ''),
    nullif(left(coalesce(p_route_path, ''), 255), ''),
    nullif(left(coalesce(p_menu_context, ''), 255), ''),
    nullif(left(coalesce(p_user_agent, ''), 512), '')
  )
  returning id into new_log_id;

  return new_log_id;
end;
$$;

grant execute on function public.log_system_error(text, text, text, text, text, text, text, text) to anon, authenticated;
