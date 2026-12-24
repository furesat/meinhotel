-- Corrects two mistakes of the Austrian default pack in hotels that were created
-- before it was fixed (lib/defaults/master-data.ts). Only rows that still carry
-- the untouched seed value are changed; anything a hotel edited stays as it is.
--
-- 1) The bar menu was seeded with Turkish lira amounts in euro hotels
--    (Aperol Spritz EUR 380.00). The euro start prices are the same list / 40.
-- 2) Restaurant meals were seeded at 13 % VAT. In Austria food served in a
--    restaurant is taxed at 10 % (§ 10 Abs. 2 UStG).

-- 1) Bar prices -------------------------------------------------------------
with seed(code, lira_cents, euro_cents) as (
  values
    ('BAR_ESPRESSO_MARTINI', 42000, 1050), ('BAR_NEGRONI', 39000, 980), ('BAR_MOJITO', 36000, 900),
    ('BAR_APEROL_SPRITZ', 38000, 950), ('BAR_MARGARITA', 34000, 850), ('BAR_WHISKEY_SOUR', 37000, 930),
    ('BAR_WINE_RED', 29000, 730), ('BAR_WINE_WHITE', 29000, 730), ('BAR_WINE_ROSE', 30000, 750),
    ('BAR_PROSECCO', 32000, 800), ('BAR_BEER_PREMIUM', 26000, 650), ('BAR_BEER_LOCAL', 18000, 450),
    ('BAR_BEER_IPA', 28000, 700), ('BAR_ESPRESSO', 12000, 300), ('BAR_CAPPUCCINO', 16000, 400),
    ('BAR_LATTE', 17000, 430), ('BAR_TURKISH_COFFEE', 13000, 330), ('BAR_CHEESECAKE', 32000, 800),
    ('BAR_SOUFFLE', 34000, 850), ('BAR_TIRAMISU', 31000, 780), ('BAR_CLUB_SANDWICH', 35000, 880),
    ('BAR_MIXED_NUTS', 21000, 530), ('BAR_CHEESE_PLATE', 42000, 1050), ('BAR_OLIVE_PLATE', 16000, 400),
    ('BAR_SINGLE_MALT', 55000, 1380), ('BAR_GIN_TONIC', 48000, 1200), ('BAR_CHAMPAGNE', 62000, 1550),
    ('BAR_COGNAC', 58000, 1450), ('BAR_MINERAL_WATER', 9000, 230), ('BAR_COLA', 11000, 280),
    ('BAR_FRESH_ORANGE', 15000, 380), ('BAR_LEMONADE', 14000, 350)
)
update public.products p
set price_gross_cents = case when p.price_gross_cents = seed.lira_cents then seed.euro_cents else p.price_gross_cents end,
    unit_price_gross_cents = case when p.unit_price_gross_cents = seed.lira_cents then seed.euro_cents else p.unit_price_gross_cents end
from seed, public.hotels h
where h.id = p.hotel_id
  and h.currency = 'EUR'
  and p.code = seed.code
  and (p.price_gross_cents = seed.lira_cents or p.unit_price_gross_cents = seed.lira_cents);

-- 2) Restaurant VAT ----------------------------------------------------------
insert into public.tax_rates (hotel_id, name, rate_percent, kind, is_active)
select h.id, 'USt 10% Speisen', 10, 'food', true
from public.hotels h
where h.country = 'AT'
  and exists (
    select 1 from public.tax_rates t
    where t.hotel_id = h.id and t.name = 'USt 13%' and t.rate_percent = 13 and t.kind = 'food'
  )
  and not exists (
    select 1 from public.tax_rates t where t.hotel_id = h.id and t.name = 'USt 10% Speisen'
  );

update public.revenue_codes rc
set tax_rate_id = food.id
from public.tax_rates old_rate, public.tax_rates food
where rc.code = 'RESTAURANT'
  and old_rate.id = rc.tax_rate_id and old_rate.hotel_id = rc.hotel_id
  and old_rate.name = 'USt 13%' and old_rate.rate_percent = 13 and old_rate.kind = 'food'
  and food.hotel_id = rc.hotel_id and food.name = 'USt 10% Speisen' and food.rate_percent = 10;

update public.products p
set tax_rate_id = food.id
from public.tax_rates old_rate, public.tax_rates food
where p.code in ('LUNCH', 'DINNER', 'ROOM_SERVICE', 'BAR_CHEESECAKE', 'BAR_SOUFFLE', 'BAR_TIRAMISU', 'BAR_CLUB_SANDWICH', 'BAR_CHEESE_PLATE', 'BAR_OLIVE_PLATE')
  and old_rate.id = p.tax_rate_id and old_rate.hotel_id = p.hotel_id
  and old_rate.name = 'USt 13%' and old_rate.rate_percent = 13 and old_rate.kind = 'food'
  and food.hotel_id = p.hotel_id and food.name = 'USt 10% Speisen' and food.rate_percent = 10;

-- 13 % stays available, but no longer as the fallback rate for food lines.
update public.tax_rates t
set kind = 'other'
where t.name = 'USt 13%' and t.rate_percent = 13 and t.kind = 'food'
  and exists (
    select 1 from public.tax_rates food
    where food.hotel_id = t.hotel_id and food.name = 'USt 10% Speisen' and food.kind = 'food' and food.is_active
  );
