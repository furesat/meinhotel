-- Public booking abuse protection.
--
-- The guest-facing booking flow runs without authentication and uses a trusted
-- server/service-role client. Rate limiting therefore has to be enforced on the
-- server and shared across all application instances; process-local counters are
-- not sufficient on a horizontally scaled deployment.

create table if not exists public.public_booking_rate_limits (
  scope text not null,
  key_hash text not null,
  window_started_at timestamptz not null default clock_timestamp(),
  hit_count integer not null default 0 check (hit_count >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (scope, key_hash)
);

create index if not exists public_booking_rate_limits_updated_at_idx
  on public.public_booking_rate_limits (updated_at);

alter table public.public_booking_rate_limits enable row level security;

revoke all on table public.public_booking_rate_limits from anon, authenticated;

create or replace function public.consume_public_booking_rate_limit(
  p_scope text,
  p_key_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_count integer;
  v_window_started_at timestamptz;
begin
  if p_scope is null or btrim(p_scope) = '' or length(p_scope) > 80 then
    raise exception 'invalid rate-limit scope' using errcode = '22023';
  end if;
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid rate-limit key hash' using errcode = '22023';
  end if;
  if p_limit < 1 or p_limit > 10000 then
    raise exception 'invalid rate-limit limit' using errcode = '22023';
  end if;
  if p_window_seconds < 1 or p_window_seconds > 604800 then
    raise exception 'invalid rate-limit window' using errcode = '22023';
  end if;

  -- Keep the tiny abuse-control table self-cleaning without storing raw IP or
  -- e-mail values. The index makes this bounded cleanup cheap.
  delete from public.public_booking_rate_limits
   where updated_at < v_now - interval '7 days';

  insert into public.public_booking_rate_limits as rl (
    scope,
    key_hash,
    window_started_at,
    hit_count,
    updated_at
  )
  values (p_scope, p_key_hash, v_now, 1, v_now)
  on conflict (scope, key_hash) do update
    set window_started_at = case
          when rl.window_started_at <= v_now - make_interval(secs => p_window_seconds)
            then v_now
          else rl.window_started_at
        end,
        hit_count = case
          when rl.window_started_at <= v_now - make_interval(secs => p_window_seconds)
            then 1
          else rl.hit_count + 1
        end,
        updated_at = v_now
  returning public.public_booking_rate_limits.hit_count,
            public.public_booking_rate_limits.window_started_at
       into v_count, v_window_started_at;

  return query
  select
    v_count <= p_limit,
    greatest(p_limit - v_count, 0),
    case
      when v_count <= p_limit then 0
      else greatest(
        ceil(extract(epoch from (
          v_window_started_at + make_interval(secs => p_window_seconds) - v_now
        )))::integer,
        1
      )
    end;
end;
$$;

revoke all on function public.consume_public_booking_rate_limit(text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_public_booking_rate_limit(text, text, integer, integer) to service_role;

comment on table public.public_booking_rate_limits is
  'Hashed, short-lived counters for unauthenticated public booking abuse protection; never stores raw IP or e-mail identities.';
comment on function public.consume_public_booking_rate_limit(text, text, integer, integer) is
  'Atomically consumes one shared public-booking rate-limit token. Service-role only.';
