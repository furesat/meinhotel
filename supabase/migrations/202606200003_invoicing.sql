-- Phase 8 (partial): Invoicing.
-- Legally structured invoices generated from a stay: gapless sequential numbers,
-- immutability after issuing, credit-note corrections (Storno/Gutschrift), a
-- per-rate-group VAT breakdown, and PDF rendering (server-side, app layer).
--
-- Legal framing: Austria (configurable). This is NOT tax advice. All rates and
-- thresholds live in configurable data (public.tax_rates, hotels.city_tax_cents);
-- operators must confirm rules with a Steuerberater. No Austrian percentage is
-- hardcoded here.
--
-- Depends on earlier migrations: hotels, reservations, guests, tax_rates,
-- public.set_updated_at(), public.is_hotel_member(uuid).

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete set null,
  type text not null check (type in ('invoice', 'credit_note')),
  -- set only on credit_note: the issued invoice this note cancels
  cancels_invoice_id uuid references public.invoices(id),
  status text not null default 'draft' check (status in ('draft', 'issued', 'cancelled')),
  -- assigned ONLY at issue; unique per hotel (nulls are distinct so drafts are fine)
  invoice_number text,
  issued_at timestamptz,
  -- recipient is a SNAPSHOT (guest or company), copied/edited on the draft and
  -- frozen at issue:
  bill_to_name text,
  bill_to_address text,
  bill_to_tax_id text,
  currency text not null,
  -- amount snapshots (integer cents), frozen at issue:
  subtotal_net_cents integer not null default 0,
  tax_total_cents integer not null default 0,
  total_gross_cents integer not null default 0,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint invoices_unique_number_per_hotel unique (hotel_id, invoice_number),
  constraint invoices_credit_note_links check (
    (type = 'credit_note' and cancels_invoice_id is not null)
    or (type = 'invoice' and cancels_invoice_id is null)
  ),
  constraint invoices_issued_has_number check (
    (status = 'draft' and invoice_number is null and issued_at is null)
    or (status in ('issued', 'cancelled') and invoice_number is not null and issued_at is not null)
  )
);

create table if not exists public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  description text not null,
  kind text not null check (kind in ('accommodation', 'food', 'extra', 'city_tax')),
  quantity numeric not null,
  -- GROSS price (incl. VAT), integer cents
  unit_price_gross_cents integer not null,
  -- SNAPSHOT of the applied VAT rate
  tax_rate_percent numeric(5,2) not null,
  -- quantity * unit_price_gross, integer cents
  line_gross_cents integer not null,
  sort_order integer not null default 0
);

create table if not exists public.invoice_sequences (
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  year integer not null,
  last_number integer not null default 0,
  primary key (hotel_id, year)
);

create index if not exists invoices_hotel_id_idx on public.invoices(hotel_id);
create index if not exists invoices_hotel_id_status_idx on public.invoices(hotel_id, status);
create index if not exists invoices_hotel_id_issued_at_idx on public.invoices(hotel_id, issued_at);
create index if not exists invoices_reservation_id_idx on public.invoices(reservation_id);
create index if not exists invoices_cancels_invoice_id_idx on public.invoices(cancels_invoice_id);
create index if not exists invoice_items_invoice_id_idx on public.invoice_items(invoice_id);
create index if not exists invoice_items_hotel_id_idx on public.invoice_items(hotel_id);

drop trigger if exists set_invoices_updated_at on public.invoices;
create trigger set_invoices_updated_at
before update on public.invoices
for each row
execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Immutability: once an invoice leaves 'draft' it (and its items) cannot be
-- updated or deleted. The only controlled change is the issued -> cancelled
-- transition performed by cancel_invoice, which sets a transaction-local GUC
-- to bypass the guard.
-- ---------------------------------------------------------------------------

create or replace function public.enforce_invoice_immutability()
returns trigger
language plpgsql
as $$
begin
  if current_setting('app.bypass_invoice_immutability', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Issued or cancelled invoices cannot be deleted (id=%).', old.id
        using errcode = '23514';
    end if;
    return old;
  end if;

  -- UPDATE
  if old.status <> 'draft' then
    raise exception 'Issued or cancelled invoices are immutable (id=%).', old.id
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_invoice_item_immutability()
returns trigger
language plpgsql
as $$
declare
  v_invoice_id uuid;
  v_status text;
begin
  if current_setting('app.bypass_invoice_immutability', true) = 'on' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  v_invoice_id := case when tg_op = 'DELETE' then old.invoice_id else new.invoice_id end;
  select status into v_status from public.invoices where id = v_invoice_id;

  if v_status is not null and v_status <> 'draft' then
    raise exception 'Items of issued or cancelled invoices are immutable.'
      using errcode = '23514';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists enforce_invoice_immutability on public.invoices;
create trigger enforce_invoice_immutability
before update or delete on public.invoices
for each row
execute function public.enforce_invoice_immutability();

drop trigger if exists enforce_invoice_item_immutability on public.invoice_items;
create trigger enforce_invoice_item_immutability
before update or delete on public.invoice_items
for each row
execute function public.enforce_invoice_item_immutability();

-- ---------------------------------------------------------------------------
-- Amount snapshot helper: per-rate-group VAT breakdown, rounded ONCE per group
-- (not per line) to avoid rounding drift. Money is integer cents. Returns net,
-- tax and gross totals computed from the invoice's items.
-- ---------------------------------------------------------------------------

create or replace function public.invoice_amount_snapshot(
  p_invoice_id uuid,
  out subtotal_net_cents integer,
  out tax_total_cents integer,
  out total_gross_cents integer
)
language plpgsql
stable
as $$
begin
  select coalesce(sum(line_gross_cents), 0)
    into total_gross_cents
    from public.invoice_items
    where invoice_id = p_invoice_id;

  -- group_net = round(group_gross / (1 + rate/100)); round() on numeric is
  -- half-away-from-zero, which also behaves symmetrically for credit notes.
  select coalesce(sum(round(g.group_gross::numeric / (1 + g.rate / 100.0))), 0)::integer
    into subtotal_net_cents
    from (
      select tax_rate_percent as rate, sum(line_gross_cents) as group_gross
      from public.invoice_items
      where invoice_id = p_invoice_id
      group by tax_rate_percent
    ) g;

  tax_total_cents := total_gross_cents - subtotal_net_cents;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sequence allocator: locks the (hotel_id, year) row, increments gaplessly and
-- returns the next 'YYYY-NNNN' number. Internal use only (called by the issuing
-- and cancelling functions, which already verified membership).
-- ---------------------------------------------------------------------------

create or replace function public.next_invoice_number(p_hotel_id uuid, p_year integer)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_next integer;
begin
  insert into public.invoice_sequences (hotel_id, year, last_number)
  values (p_hotel_id, p_year, 0)
  on conflict (hotel_id, year) do nothing;

  -- Lock the row so concurrent issuing serializes: no gaps, no duplicates.
  select last_number + 1
    into v_next
    from public.invoice_sequences
    where hotel_id = p_hotel_id and year = p_year
    for update;

  update public.invoice_sequences
    set last_number = v_next
    where hotel_id = p_hotel_id and year = p_year;

  return p_year::text || '-' || lpad(v_next::text, 4, '0');
end;
$$;

-- ---------------------------------------------------------------------------
-- issue_invoice: in ONE transaction, verify membership, allocate a gapless
-- number, freeze amount + recipient snapshots, mark issued. Returns the number.
-- ---------------------------------------------------------------------------

create or replace function public.issue_invoice(p_invoice_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hotel_id uuid;
  v_status text;
  v_type text;
  v_bill_to_name text;
  v_year integer := extract(year from now())::integer;
  v_number text;
  v_net integer;
  v_tax integer;
  v_gross integer;
begin
  select hotel_id, status, type, bill_to_name
    into v_hotel_id, v_status, v_type, v_bill_to_name
    from public.invoices
    where id = p_invoice_id
    for update;

  if v_hotel_id is null then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if not public.is_hotel_member(v_hotel_id) then
    raise exception 'Not authorized for this hotel.' using errcode = '42501';
  end if;
  if v_status <> 'draft' then
    raise exception 'Only draft invoices can be issued.' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(v_bill_to_name, '')), '') is null then
    raise exception 'A recipient name is required before issuing.' using errcode = '22023';
  end if;

  select s.subtotal_net_cents, s.tax_total_cents, s.total_gross_cents
    into v_net, v_tax, v_gross
    from public.invoice_amount_snapshot(p_invoice_id) s;

  v_number := public.next_invoice_number(v_hotel_id, v_year);

  update public.invoices
    set invoice_number = v_number,
        status = 'issued',
        issued_at = now(),
        subtotal_net_cents = v_net,
        tax_total_cents = v_tax,
        total_gross_cents = v_gross
    where id = p_invoice_id;

  return v_number;
end;
$$;

-- ---------------------------------------------------------------------------
-- cancel_invoice (Storno / Gutschrift): never edits or deletes the original.
-- Creates a new issued credit_note that reverses the original's items (negative
-- gross), assigns it the next sequential number, then marks the original
-- 'cancelled'. Both stay permanently retrievable. Returns the credit note id.
-- ---------------------------------------------------------------------------

create or replace function public.cancel_invoice(p_invoice_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_orig public.invoices%rowtype;
  v_year integer := extract(year from now())::integer;
  v_number text;
  v_note_id uuid;
  v_net integer;
  v_tax integer;
  v_gross integer;
begin
  select * into v_orig from public.invoices where id = p_invoice_id for update;

  if v_orig.id is null then
    raise exception 'Invoice not found.' using errcode = 'P0002';
  end if;
  if not public.is_hotel_member(v_orig.hotel_id) then
    raise exception 'Not authorized for this hotel.' using errcode = '42501';
  end if;
  if v_orig.type <> 'invoice' then
    raise exception 'Only invoices can be cancelled.' using errcode = '22023';
  end if;
  if v_orig.status <> 'issued' then
    raise exception 'Only issued invoices can be cancelled.' using errcode = '22023';
  end if;

  v_number := public.next_invoice_number(v_orig.hotel_id, v_year);

  insert into public.invoices (
    hotel_id, reservation_id, type, cancels_invoice_id, status, invoice_number,
    issued_at, bill_to_name, bill_to_address, bill_to_tax_id, currency, notes
  ) values (
    v_orig.hotel_id, v_orig.reservation_id, 'credit_note', v_orig.id, 'issued', v_number,
    now(), v_orig.bill_to_name, v_orig.bill_to_address, v_orig.bill_to_tax_id,
    v_orig.currency, v_orig.notes
  ) returning id into v_note_id;

  -- Copy the original's items reversed (negative gross).
  insert into public.invoice_items (
    invoice_id, hotel_id, description, kind, quantity,
    unit_price_gross_cents, tax_rate_percent, line_gross_cents, sort_order
  )
  select v_note_id, hotel_id, description, kind, quantity,
         -unit_price_gross_cents, tax_rate_percent, -line_gross_cents, sort_order
  from public.invoice_items
  where invoice_id = v_orig.id;

  select s.subtotal_net_cents, s.tax_total_cents, s.total_gross_cents
    into v_net, v_tax, v_gross
    from public.invoice_amount_snapshot(v_note_id) s;

  update public.invoices
    set subtotal_net_cents = v_net,
        tax_total_cents = v_tax,
        total_gross_cents = v_gross
    where id = v_note_id;

  -- Controlled status change on the original: bypass the immutability guard.
  perform set_config('app.bypass_invoice_immutability', 'on', true);
  update public.invoices set status = 'cancelled' where id = v_orig.id;
  perform set_config('app.bypass_invoice_immutability', 'off', true);

  return v_note_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
-- invoice_sequences carries no client policies: only the SECURITY DEFINER
-- functions above ever read or write it.
alter table public.invoice_sequences enable row level security;

create policy "members can select invoices" on public.invoices for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert invoices" on public.invoices for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update invoices" on public.invoices for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete invoices" on public.invoices for delete to authenticated using (public.is_hotel_member(hotel_id));

create policy "members can select invoice items" on public.invoice_items for select to authenticated using (public.is_hotel_member(hotel_id));
create policy "members can insert invoice items" on public.invoice_items for insert to authenticated with check (public.is_hotel_member(hotel_id));
create policy "members can update invoice items" on public.invoice_items for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
create policy "members can delete invoice items" on public.invoice_items for delete to authenticated using (public.is_hotel_member(hotel_id));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.next_invoice_number(uuid, integer) from public;
revoke all on function public.issue_invoice(uuid) from public;
revoke all on function public.cancel_invoice(uuid) from public;
-- next_invoice_number is an internal helper; only the issuing/cancelling
-- functions (running as definer) call it.
grant execute on function public.issue_invoice(uuid) to authenticated;
grant execute on function public.cancel_invoice(uuid) to authenticated;
