-- Two hotels, two users (members), rooms, categories, room types, a guest.
begin;
insert into auth.users (id, email) values
  ('11111111-0000-0000-0000-000000000001', 'owner1@example.com'),
  ('22222222-0000-0000-0000-000000000002', 'owner2@example.com');

-- Hotel A
insert into public.hotels (id, name, timezone, currency, settings) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'Hotel A', 'Europe/Istanbul', 'EUR', '{}'::jsonb);
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '11111111-0000-0000-0000-000000000001', 'owner');

-- Hotel B (foreign tenant)
insert into public.hotels (id, name, timezone, currency, settings) values
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'Hotel B', 'Europe/Istanbul', 'EUR', '{}'::jsonb);
insert into public.hotel_members (hotel_id, user_id, role) values
  ('bbbbbbbb-0000-0000-0000-00000000000b', '22222222-0000-0000-0000-000000000002', 'owner');

-- Room type + category + rooms for Hotel A
insert into public.room_types (id, hotel_id, code, name, active) values
  ('a1111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', 'STD', 'Standard', true);
insert into public.room_categories (id, hotel_id, name, code, max_occupancy, min_occupancy, max_adults, max_children, room_type_id) values
  ('ac111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Standard', 'STD', 2, 1, 2, 2, 'a1111111-0000-0000-0000-000000000001');
insert into public.rooms (id, hotel_id, category_id, number, housekeeping_status, is_active) values
  ('a0111111-0000-0000-0000-000000000101', 'aaaaaaaa-0000-0000-0000-00000000000a', 'ac111111-0000-0000-0000-000000000001', '101', 'clean', true),
  ('a0111111-0000-0000-0000-000000000102', 'aaaaaaaa-0000-0000-0000-00000000000a', 'ac111111-0000-0000-0000-000000000001', '102', 'clean', true),
  ('a0111111-0000-0000-0000-000000000103', 'aaaaaaaa-0000-0000-0000-00000000000a', 'ac111111-0000-0000-0000-000000000001', '103', 'out_of_order', true);

-- A room in Hotel B (foreign)
insert into public.room_types (id, hotel_id, code, name, active) values
  ('b1111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'STD', 'Standard', true);
insert into public.room_categories (id, hotel_id, name, code, max_occupancy, min_occupancy, max_adults, max_children, room_type_id) values
  ('bc111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Standard', 'STD', 2, 1, 2, 2, 'b1111111-0000-0000-0000-000000000001');
insert into public.rooms (id, hotel_id, category_id, number, housekeeping_status, is_active) values
  ('b0111111-0000-0000-0000-000000000201', 'bbbbbbbb-0000-0000-0000-00000000000b', 'bc111111-0000-0000-0000-000000000001', '201', 'clean', true);

-- Existing guests in Hotel A and B
insert into public.guests (id, hotel_id, first_name, last_name) values
  ('a9111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Ada', 'Lovelace'),
  ('a9111111-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-00000000000a', 'Alan', 'Turing'),
  ('b9111111-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-00000000000b', 'Grace', 'Hopper');
commit;
