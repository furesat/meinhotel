create table if not exists public.reservation_groups (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  name text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reservation_groups_name_not_blank check (length(btrim(name)) > 0)
);

alter table public.reservation_groups enable row level security;

create policy "hotel members can manage reservation groups"
  on public.reservation_groups for all
  using (public.is_hotel_member(hotel_id))
  with check (public.is_hotel_member(hotel_id));

create trigger reservation_groups_set_updated_at
  before update on public.reservation_groups
  for each row execute function public.set_updated_at();

alter table public.reservations
  add column if not exists group_id uuid references public.reservation_groups(id) on delete set null;

create index if not exists reservation_groups_hotel_id_idx on public.reservation_groups(hotel_id);
create index if not exists reservations_group_id_idx on public.reservations(group_id);
