-- First live hotel website: the demo tenant (demo@fures.tech).
--
-- Builds the website of "Alpin Panorama Grand Resort | DEMO" on top of the data
-- the PMS already has: the website content is attached to that hotel's EXISTING
-- room types (matched by their PMS code), its EXISTING rate plans (offers) and
-- its real inventory — no room, price or availability is duplicated here.
--
-- Tenant safety: the hotel is resolved from the demo user's membership, never
-- from a hardcoded UUID, so this seed is reproducible in any environment and
-- can never write into another tenant.
--
-- Idempotent: every insert is `on conflict do nothing`, so re-running keeps
-- whatever the hotel has edited in the meantime.

do $$
declare
  v_hotel_id uuid;
  v_seeded_rooms integer;
begin
  if to_regclass('public.website_sites') is null then
    raise exception 'apply 20260915120000_hotel_website_platform.sql first (website tables are missing)';
  end if;

  select hm.hotel_id
    into v_hotel_id
  from public.hotel_members hm
  join auth.users u on u.id = hm.user_id
  where lower(u.email) = 'demo@fures.tech'
  order by hm.created_at
  limit 1;

  if v_hotel_id is null then
    raise notice 'demo@fures.tech has no hotel membership in this environment — nothing seeded';
    return;
  end if;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 1) The website itself: brand, copy, contact, policies, facilities, SEO.
  --    Locales: German (default — Austrian resort), English, Turkish.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_sites (
    hotel_id, slug, published, default_locale, locales, currency,
    brand, content, contact, policies, facilities, seo, payment_modes
  )
  values (
    v_hotel_id,
    'alpin-panorama',
    true,
    'de',
    array['de','en','tr']::text[],
    'EUR',
    jsonb_build_object(
      'primaryColor', '#1f3b33',
      'accentColor', '#c9a227',
      'surfaceColor', '#f7f4ee',
      'headingFont', 'Georgia, ''Times New Roman'', serif',
      'bodyFont', 'Inter, system-ui, -apple-system, ''Segoe UI'', sans-serif',
      -- Photography is the hotel's own content: add hero/gallery images in
      -- website_media (collection 'hero' / 'gallery') or here as heroImages.
      -- Until then the website renders its designed brand placeholders.
      'heroImages', '[]'::jsonb
    ),
    jsonb_build_object(
      'tagline', jsonb_build_object(
        'de', 'Alpines Grandhotel über dem Tal – Panorama, Spa und echte Gastfreundschaft.',
        'en', 'An alpine grand hotel above the valley – panorama, spa and true hospitality.',
        'tr', 'Vadinin üzerinde alpin bir grand otel – panorama, spa ve gerçek misafirperverlik.'
      ),
      'intro', jsonb_build_object(
        'de', E'Zwischen Bergwald und Gipfelpanorama liegt das Alpin Panorama Grand Resort: 80 Zimmer und Suiten, ein 1.200 m² großer Spa und eine Küche, die die Region auf den Teller bringt.\n\nWer direkt beim Haus bucht, bekommt den besten verfügbaren Preis, die freie Zimmerwahl innerhalb der Kategorie und einen Ansprechpartner statt einer Buchungsnummer.',
        'en', E'Between mountain forest and summit panorama lies the Alpin Panorama Grand Resort: 80 rooms and suites, a 1,200 m² spa and a kitchen that puts the region on the plate.\n\nBook directly with the hotel for the best available rate, your pick of rooms within the category, and a real person instead of a booking number.',
        'tr', E'Dağ ormanı ile zirve panoraması arasında yer alan Alpin Panorama Grand Resort: 80 oda ve suit, 1.200 m² spa ve bölgeyi tabağa taşıyan bir mutfak.\n\nDoğrudan otelden rezervasyon yapan misafirler en iyi fiyatı, kategori içinde oda tercihini ve bir rezervasyon numarası yerine gerçek bir muhatabı bulur.'
      ),
      'about', jsonb_build_object(
        'de', E'Das Haus wird in zweiter Generation geführt. Aus einer Pension mit zwölf Betten wurde ein Resort mit 80 Zimmern – geblieben ist die Idee, dass ein Berghotel ein Zuhause auf Zeit sein soll.\n\nUnsere Küche arbeitet mit Höfen aus der Umgebung, der Spa-Bereich nutzt Bergquellwasser, und im Winter starten Sie direkt vom Skiraum in den Tag.',
        'en', E'The house is run by the second generation. What began as a twelve-bed guesthouse is now a resort with 80 rooms — what stayed is the idea that a mountain hotel should be a home for a while.\n\nOur kitchen works with farms from the valley, the spa runs on mountain spring water, and in winter your day starts right at the ski room.',
        'tr', E'Otel ikinci kuşak tarafından işletiliyor. On iki yataklı bir pansiyon olarak başlayan yer, bugün 80 odalı bir resort; değişmeyen tek şey, bir dağ otelinin geçici bir ev olması gerektiği fikri.\n\nMutfağımız vadideki çiftliklerle çalışıyor, spa bölümü dağ kaynak suyu kullanıyor, kışın ise güne doğrudan kayak odasından başlıyorsunuz.'
      ),
      'facilitiesIntro', jsonb_build_object(
        'de', 'Spa, Küche, Berg: alles, was den Aufenthalt trägt – ohne Aufpreis für das Selbstverständliche.',
        'en', 'Spa, kitchen, mountain: everything that carries your stay — with no surcharge for the obvious.',
        'tr', 'Spa, mutfak, dağ: konaklamanızı taşıyan her şey – olması gerekene ek ücret yok.'
      ),
      'locationIntro', jsonb_build_object(
        'de', 'Fünfzehn Minuten vom Ortszentrum, zwanzig von der Bergbahn, fünfzig vom Flughafen Salzburg.',
        'en', 'Fifteen minutes from the village, twenty from the cable car, fifty from Salzburg airport.',
        'tr', 'Köy merkezine on beş, teleferiğe yirmi, Salzburg Havalimanı''na elli dakika.'
      ),
      'galleryIntro', jsonb_build_object(
        'de', 'Ein Blick in Haus, Zimmer und Umgebung.',
        'en', 'A look at the house, the rooms and the surroundings.',
        'tr', 'Otele, odalara ve çevreye bir bakış.'
      ),
      'offersIntro', jsonb_build_object(
        'de', 'Pakete, die es nur bei Direktbuchung gibt.',
        'en', 'Packages available only when booking direct.',
        'tr', 'Yalnızca doğrudan rezervasyonda geçerli paketler.'
      )
    ),
    jsonb_build_object(
      'addressLine', 'Panoramastraße 12',
      'postalCode', '5020',
      'city', 'Salzburg',
      'country', 'AT',
      'phone', '+43 662 000 000',
      'email', 'demo@fures.tech',
      'latitude', 47.8095,
      'longitude', 13.0550,
      'social', jsonb_build_object()
    ),
    jsonb_build_object(
      'checkInTime', '15:00',
      'checkOutTime', '11:00',
      'askAddress', false,
      'cancellation', jsonb_build_object(
        'de', 'Kostenfreie Stornierung bis 14 Tage vor Anreise. Danach wird die erste Nacht verrechnet. Nicht erstattbare Raten sind ab Buchung verbindlich.',
        'en', 'Free cancellation up to 14 days before arrival. After that the first night is charged. Non-refundable rates are binding from the moment of booking.',
        'tr', 'Girişten 14 gün öncesine kadar ücretsiz iptal. Sonrasında ilk gece ücreti tahsil edilir. İade edilmeyen fiyatlar rezervasyon anından itibaren bağlayıcıdır.'
      ),
      'children', jsonb_build_object(
        'de', 'Kinder bis 5 Jahre übernachten im Zimmer der Eltern kostenfrei. Kinderpreise richten sich nach Alter und Zimmerkategorie.',
        'en', 'Children up to 5 stay free in their parents'' room. Children''s rates depend on age and room category.',
        'tr', '5 yaşına kadar çocuklar ebeveyn odasında ücretsiz konaklar. Çocuk fiyatları yaşa ve oda tipine göre belirlenir.'
      ),
      'pets', jsonb_build_object(
        'de', 'Hunde sind nach Voranmeldung willkommen (Gebühr pro Nacht, siehe Extras).',
        'en', 'Dogs are welcome when announced in advance (fee per night, see extras).',
        'tr', 'Köpekler önceden bildirilmek kaydıyla kabul edilir (gecelik ücret, ekstralara bakınız).'
      ),
      'house', jsonb_build_object(
        'de', 'Das gesamte Haus ist Nichtraucherbereich. Der Spa-Bereich ist ab 16 Jahren zugänglich.',
        'en', 'The entire house is non-smoking. The spa area is open to guests aged 16 and over.',
        'tr', 'Otelin tamamı sigara içilmeyen alandır. Spa bölümü 16 yaş ve üzeri misafirlere açıktır.'
      ),
      'taxNote', jsonb_build_object(
        'de', 'Preise inklusive Steuern. Die Ortstaxe wird vor Ort erhoben.',
        'en', 'Rates include taxes. The local visitor''s tax is charged on site.',
        'tr', 'Fiyatlara vergiler dahildir. Şehir/konaklama vergisi otelde tahsil edilir.'
      )
    ),
    jsonb_build_array(
      jsonb_build_object('code','spa','name', jsonb_build_object('de','Alpin Spa (1.200 m²)','en','Alpine spa (1,200 m²)','tr','Alpin Spa (1.200 m²)'),
        'description', jsonb_build_object('de','Saunawelt, Innenpool, Ruheräume mit Talblick.','en','Sauna world, indoor pool, quiet rooms facing the valley.','tr','Sauna dünyası, kapalı havuz, vadi manzaralı dinlenme alanları.')),
      jsonb_build_object('code','restaurant','name', jsonb_build_object('de','Panorama-Restaurant','en','Panorama restaurant','tr','Panorama restoran'),
        'description', jsonb_build_object('de','Regionale Küche, Halbpension und À-la-carte-Abende.','en','Regional cuisine, half board and à la carte evenings.','tr','Yöresel mutfak, yarım pansiyon ve à la carte akşamlar.')),
      jsonb_build_object('code','ski','name', jsonb_build_object('de','Skiraum & Verleih','en','Ski room & rental','tr','Kayak odası & kiralama'),
        'description', jsonb_build_object('de','Beheizter Skiraum, Verleih und Skipass-Vorverkauf im Haus.','en','Heated ski room, rental and ski pass pre-sale in house.','tr','Isıtmalı kayak odası, kiralama ve otelde skipass satışı.')),
      jsonb_build_object('code','pool','name', jsonb_build_object('de','Indoor-Pool','en','Indoor pool','tr','Kapalı havuz')),
      jsonb_build_object('code','parking','name', jsonb_build_object('de','Tiefgarage','en','Underground parking','tr','Kapalı otopark')),
      jsonb_build_object('code','conference','name', jsonb_build_object('de','Tagungsräume','en','Meeting rooms','tr','Toplantı salonları'),
        'description', jsonb_build_object('de','Drei Räume für 8 bis 60 Personen, Tageslicht.','en','Three rooms for 8 to 60 people, daylight.','tr','8–60 kişilik, gün ışığı alan üç salon.')),
      jsonb_build_object('code','kids','name', jsonb_build_object('de','Kinderclub','en','Kids'' club','tr','Çocuk kulübü')),
      jsonb_build_object('code','hiking','name', jsonb_build_object('de','Geführte Wanderungen','en','Guided hikes','tr','Rehberli yürüyüşler'))
    ),
    jsonb_build_object(
      'title', jsonb_build_object(
        'de','Alpin Panorama Grand Resort – Bestpreis direkt buchen',
        'en','Alpin Panorama Grand Resort – book direct for the best rate',
        'tr','Alpin Panorama Grand Resort – en iyi fiyat doğrudan otelden'
      ),
      'description', jsonb_build_object(
        'de','Alpines Resort mit 80 Zimmern, 1.200 m² Spa und Panoramarestaurant. Zimmer, Preise und Verfügbarkeit direkt aus dem Haus.',
        'en','Alpine resort with 80 rooms, a 1,200 m² spa and a panorama restaurant. Rooms, rates and availability straight from the hotel.',
        'tr','80 oda, 1.200 m² spa ve panorama restoranı olan alpin resort. Odalar, fiyatlar ve müsaitlik doğrudan otelden.'
      ),
      'indexable', true
    ),
    array['pay_at_hotel']::text[]
  )
  on conflict (hotel_id) do nothing;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 2) Marketing content for the hotel's EXISTING room types (matched by the
  --    PMS room-type code). Capacity, inventory and prices stay in the PMS.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_room_content (
    hotel_id, room_type_id, slug, title, description, highlights, amenities,
    size_sqm, bed_setup, view_label, seo, sort_order
  )
  select
    v_hotel_id, rt.id, c.slug, c.title, c.description, c.highlights, c.amenities,
    c.size_sqm, c.bed_setup, c.view_label, c.seo, c.sort_order
  from (
    values
      (
        'STD', 'alpin-doppelzimmer', 1, 26, 'Doppelbett 180 × 200',
        jsonb_build_object('de','Alpin Doppelzimmer','en','Alpine Double Room','tr','Alpin Çift Kişilik Oda'),
        jsonb_build_object(
          'de','Unser klassisches Zimmer mit Zirbenholz, bodentiefem Fenster und Blick auf den Bergwald. Ruhig gelegen, ideal für Paare und kurze Aufenthalte.',
          'en','Our classic room in Swiss pine, with a floor-to-ceiling window facing the mountain forest. Quiet, ideal for couples and short stays.',
          'tr','Alpin çamı, zeminden tavana pencere ve dağ ormanı manzarasıyla klasik odamız. Sessiz konumu ile çiftler ve kısa konaklamalar için ideal.'
        ),
        jsonb_build_array(
          jsonb_build_object('de','Zirbenholz-Einrichtung','en','Swiss pine interior','tr','Alpin çam mobilya'),
          jsonb_build_object('de','Bergwaldblick','en','Mountain forest view','tr','Dağ ormanı manzarası')
        ),
        jsonb_build_array(
          jsonb_build_object('de','Kostenfreies WLAN','en','Free Wi-Fi','tr','Ücretsiz Wi-Fi'),
          jsonb_build_object('de','Regendusche','en','Rain shower','tr','Yağmur duş'),
          jsonb_build_object('de','Safe & Minibar','en','Safe & minibar','tr','Kasa & minibar'),
          jsonb_build_object('de','Smart-TV','en','Smart TV','tr','Smart TV'),
          jsonb_build_object('de','Fußbodenheizung','en','Underfloor heating','tr','Yerden ısıtma')
        ),
        jsonb_build_object('de','Bergwald','en','Mountain forest','tr','Dağ ormanı'),
        jsonb_build_object(
          'title', jsonb_build_object('de','Alpin Doppelzimmer – direkt buchen','en','Alpine Double Room – book direct','tr','Alpin Çift Kişilik Oda – doğrudan rezervasyon'),
          'description', jsonb_build_object('de','26 m², Zirbenholz, Bergwaldblick. Bestpreis bei Direktbuchung.','en','26 m², Swiss pine, forest view. Best rate when booking direct.','tr','26 m², alpin çam, orman manzarası. Doğrudan rezervasyonda en iyi fiyat.')
        )
      ),
      (
        'COM', 'alpin-komfortzimmer', 2, 32, 'Doppelbett + Schlafsofa',
        jsonb_build_object('de','Alpin Komfortzimmer','en','Alpine Comfort Room','tr','Alpin Konfor Oda'),
        jsonb_build_object(
          'de','Mehr Platz, Südbalkon und eine Sitzecke für den Nachmittag. Das Komfortzimmer nimmt auch zwei Kinder auf, ohne dass es eng wird.',
          'en','More space, a south-facing balcony and a seating corner for the afternoon. The comfort room takes two children without feeling crowded.',
          'tr','Daha fazla alan, güney balkonu ve öğleden sonraları için oturma köşesi. Konfor oda, iki çocukla da dar gelmez.'
        ),
        jsonb_build_array(
          jsonb_build_object('de','Südbalkon','en','South-facing balcony','tr','Güney balkon'),
          jsonb_build_object('de','Sitzecke','en','Seating corner','tr','Oturma köşesi'),
          jsonb_build_object('de','Platz für zwei Kinder','en','Room for two children','tr','İki çocuğa uygun')
        ),
        jsonb_build_array(
          jsonb_build_object('de','Kostenfreies WLAN','en','Free Wi-Fi','tr','Ücretsiz Wi-Fi'),
          jsonb_build_object('de','Balkon','en','Balcony','tr','Balkon'),
          jsonb_build_object('de','Nespresso-Maschine','en','Nespresso machine','tr','Nespresso makinesi'),
          jsonb_build_object('de','Regendusche','en','Rain shower','tr','Yağmur duş'),
          jsonb_build_object('de','Safe & Minibar','en','Safe & minibar','tr','Kasa & minibar')
        ),
        jsonb_build_object('de','Tal & Südsonne','en','Valley, south facing','tr','Vadi, güney cephe'),
        jsonb_build_object(
          'title', jsonb_build_object('de','Alpin Komfortzimmer mit Südbalkon','en','Alpine Comfort Room with balcony','tr','Güney balkonlu Alpin Konfor Oda'),
          'description', jsonb_build_object('de','32 m² mit Südbalkon, Platz für bis zu vier Gäste.','en','32 m² with a south balcony, space for up to four guests.','tr','32 m², güney balkonlu, dört misafire kadar.')
        )
      ),
      (
        'DEL', 'panorama-deluxe', 3, 38, 'Kingsize 200 × 200',
        jsonb_build_object('de','Panorama Deluxe','en','Panorama Deluxe','tr','Panorama Deluxe'),
        jsonb_build_object(
          'de','Das Zimmer für den Ausblick: raumhohe Panoramafenster nach Süden, Kingsize-Bett und ein Bad mit freistehender Wanne vor der Bergkulisse.',
          'en','The room for the view: floor-to-ceiling panorama windows facing south, a king-size bed and a bathroom with a free-standing tub before the mountains.',
          'tr','Manzara için tasarlanan oda: güneye bakan tavana kadar panoramik pencereler, king-size yatak ve dağ manzarasına bakan küvetli banyo.'
        ),
        jsonb_build_array(
          jsonb_build_object('de','Panoramafenster nach Süden','en','South-facing panorama windows','tr','Güneye bakan panoramik pencereler'),
          jsonb_build_object('de','Freistehende Badewanne','en','Free-standing bathtub','tr','Ayaklı küvet'),
          jsonb_build_object('de','Bademantel & Spa-Tasche','en','Bathrobe & spa bag','tr','Bornoz & spa çantası')
        ),
        jsonb_build_array(
          jsonb_build_object('de','Kostenfreies WLAN','en','Free Wi-Fi','tr','Ücretsiz Wi-Fi'),
          jsonb_build_object('de','Panoramafenster','en','Panorama windows','tr','Panoramik pencere'),
          jsonb_build_object('de','Freistehende Wanne','en','Free-standing tub','tr','Ayaklı küvet'),
          jsonb_build_object('de','Nespresso-Maschine','en','Nespresso machine','tr','Nespresso makinesi'),
          jsonb_build_object('de','Bademantel','en','Bathrobe','tr','Bornoz')
        ),
        jsonb_build_object('de','Gipfelpanorama','en','Summit panorama','tr','Zirve panoraması'),
        jsonb_build_object(
          'title', jsonb_build_object('de','Panorama Deluxe mit Bergblick','en','Panorama Deluxe with mountain view','tr','Dağ manzaralı Panorama Deluxe'),
          'description', jsonb_build_object('de','38 m², Panoramafenster, freistehende Wanne.','en','38 m², panorama windows, free-standing tub.','tr','38 m², panoramik pencere, ayaklı küvet.')
        )
      ),
      (
        'JSU', 'junior-suite-alpenblick', 4, 45, 'Kingsize + Schlafcouch',
        jsonb_build_object('de','Junior Suite Alpenblick','en','Junior Suite Alpenblick','tr','Junior Suit Alpenblick'),
        jsonb_build_object(
          'de','Wohnen und Schlafen getrennt, dazu ein Balkon über dem Tal. Die Junior Suite ist unsere Empfehlung für längere Aufenthalte und für Familien mit zwei Kindern.',
          'en','Living and sleeping areas separated, plus a balcony above the valley. The junior suite is our recommendation for longer stays and families with two children.',
          'tr','Oturma ve yatak bölümü ayrı, üstelik vadiye bakan balkonlu. Junior suit, uzun konaklamalar ve iki çocuklu aileler için önerimiz.'
        ),
        jsonb_build_array(
          jsonb_build_object('de','Getrennter Wohnbereich','en','Separate living area','tr','Ayrı oturma bölümü'),
          jsonb_build_object('de','Balkon über dem Tal','en','Balcony above the valley','tr','Vadiye bakan balkon'),
          jsonb_build_object('de','Bis zu 5 Gäste','en','Up to 5 guests','tr','5 misafire kadar')
        ),
        jsonb_build_array(
          jsonb_build_object('de','Kostenfreies WLAN','en','Free Wi-Fi','tr','Ücretsiz Wi-Fi'),
          jsonb_build_object('de','Wohnbereich mit Sofa','en','Living area with sofa','tr','Kanepeli oturma alanı'),
          jsonb_build_object('de','Balkon','en','Balcony','tr','Balkon'),
          jsonb_build_object('de','Regendusche & Wanne','en','Rain shower & tub','tr','Yağmur duş & küvet'),
          jsonb_build_object('de','Nespresso-Maschine','en','Nespresso machine','tr','Nespresso makinesi')
        ),
        jsonb_build_object('de','Alpenblick','en','Alpine view','tr','Alp manzarası'),
        jsonb_build_object(
          'title', jsonb_build_object('de','Junior Suite mit Alpenblick','en','Junior Suite with alpine view','tr','Alp manzaralı Junior Suit'),
          'description', jsonb_build_object('de','45 m², getrennter Wohnbereich, Balkon, bis zu 5 Gäste.','en','45 m², separate living area, balcony, up to 5 guests.','tr','45 m², ayrı oturma alanı, balkon, 5 misafire kadar.')
        )
      ),
      (
        'PAN', 'panorama-penthouse-suite', 5, 78, 'Zwei Schlafzimmer, Kingsize',
        jsonb_build_object('de','Panorama Penthouse Suite','en','Panorama Penthouse Suite','tr','Panorama Penthouse Suit'),
        jsonb_build_object(
          'de','Die oberste Etage, für sich allein: zwei Schlafzimmer, ein offener Wohnraum mit Kamin und eine Dachterrasse, von der aus das Tal abends zur Ruhe kommt.',
          'en','The top floor to yourself: two bedrooms, an open living space with a fireplace and a roof terrace from which the valley settles down in the evening.',
          'tr','En üst kat tamamen size ait: iki yatak odası, şömineli açık oturma alanı ve akşamları vadinin dinginleştiği bir çatı terası.'
        ),
        jsonb_build_array(
          jsonb_build_object('de','Private Dachterrasse','en','Private roof terrace','tr','Özel çatı terası'),
          jsonb_build_object('de','Zwei Schlafzimmer','en','Two bedrooms','tr','İki yatak odası'),
          jsonb_build_object('de','Kamin im Wohnraum','en','Fireplace in the living room','tr','Oturma alanında şömine')
        ),
        jsonb_build_array(
          jsonb_build_object('de','Kostenfreies WLAN','en','Free Wi-Fi','tr','Ücretsiz Wi-Fi'),
          jsonb_build_object('de','Dachterrasse','en','Roof terrace','tr','Çatı terası'),
          jsonb_build_object('de','Kamin','en','Fireplace','tr','Şömine'),
          jsonb_build_object('de','Zwei Bäder','en','Two bathrooms','tr','İki banyo'),
          jsonb_build_object('de','Kaffeebar','en','Coffee bar','tr','Kahve barı'),
          jsonb_build_object('de','Bademantel & Spa-Tasche','en','Bathrobe & spa bag','tr','Bornoz & spa çantası')
        ),
        jsonb_build_object('de','Rundumblick','en','Panoramic all-round view','tr','360° manzara'),
        jsonb_build_object(
          'title', jsonb_build_object('de','Penthouse Suite mit Dachterrasse','en','Penthouse suite with roof terrace','tr','Çatı teraslı Penthouse Suit'),
          'description', jsonb_build_object('de','78 m², zwei Schlafzimmer, Kamin, private Dachterrasse.','en','78 m², two bedrooms, fireplace, private roof terrace.','tr','78 m², iki yatak odası, şömine, özel çatı terası.')
        )
      )
  ) as c(code, slug, sort_order, size_sqm, bed_setup, title, description, highlights, amenities, view_label, seo)
  join public.room_types rt on rt.hotel_id = v_hotel_id and rt.code = c.code and rt.active
  on conflict do nothing;

  get diagnostics v_seeded_rooms = row_count;
  raise notice 'demo website: % room type(s) got marketing content', v_seeded_rooms;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 3) Bookable extras (upsells). Board/meal plans stay in the rate plans — these
  --    are the services the guest adds on top.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_extras (hotel_id, code, name, description, pricing_mode, price_cents, currency, max_quantity, sort_order)
  values
    (v_hotel_id, 'PARKING',
     jsonb_build_object('de','Tiefgaragenplatz','en','Underground parking','tr','Kapalı otopark'),
     jsonb_build_object('de','Reservierter Stellplatz direkt unter dem Haus.','en','Reserved space directly beneath the hotel.','tr','Otelin hemen altında ayrılmış park yeri.'),
     'per_night', 1800, 'EUR', 2, 1),
    (v_hotel_id, 'SPA_DAY',
     jsonb_build_object('de','Alpin Spa Tageskarte','en','Alpine spa day pass','tr','Alpin Spa günlük kart'),
     jsonb_build_object('de','Saunawelt, Pool und Ruheräume – pro Person für den gesamten Aufenthalt.','en','Sauna world, pool and quiet rooms — per person for the whole stay.','tr','Sauna dünyası, havuz ve dinlenme alanları – konaklama boyunca kişi başı.'),
     'per_person', 3500, 'EUR', 6, 2),
    (v_hotel_id, 'TRANSFER',
     jsonb_build_object('de','Flughafentransfer Salzburg','en','Salzburg airport transfer','tr','Salzburg havalimanı transferi'),
     jsonb_build_object('de','Private Abholung, einfache Fahrt, bis zu 4 Personen.','en','Private pick-up, one way, up to 4 people.','tr','Özel karşılama, tek yön, 4 kişiye kadar.'),
     'per_stay', 9500, 'EUR', 4, 3),
    (v_hotel_id, 'LATE_CHECKOUT',
     jsonb_build_object('de','Late Check-out bis 15 Uhr','en','Late check-out until 3 pm','tr','15:00''e kadar geç çıkış'),
     jsonb_build_object('de','Nach Verfügbarkeit, pro Zimmer.','en','Subject to availability, per room.','tr','Müsaitliğe bağlı, oda başına.'),
     'per_room', 4500, 'EUR', 1, 4),
    (v_hotel_id, 'SKIPASS',
     jsonb_build_object('de','Skipass (Vorverkauf)','en','Ski pass (pre-sale)','tr','Skipass (ön satış)'),
     jsonb_build_object('de','Regionalpass pro Person und Tag, wartefrei an der Rezeption.','en','Regional pass per person per day, collected at reception without queuing.','tr','Kişi başı günlük bölge kartı, resepsiyondan sırasız teslim.'),
     'per_person_night', 6800, 'EUR', 6, 5),
    (v_hotel_id, 'DOG',
     jsonb_build_object('de','Hund im Zimmer','en','Dog in the room','tr','Odada köpek'),
     jsonb_build_object('de','Inklusive Näpfe und Decke, ohne Futter.','en','Bowls and blanket included, food not included.','tr','Mama kabı ve battaniye dahil, mama hariç.'),
     'per_night', 2500, 'EUR', 2, 6)
  on conflict do nothing;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 4) Offers bound to the hotel's EXISTING rate plans (by code). The booking
  --    engine pre-selects that plan — the price still comes from the rate engine.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_offers (hotel_id, slug, title, description, badge, terms, rate_plan_id, min_nights, sort_order)
  select v_hotel_id, o.slug, o.title, o.description, o.badge, o.terms, rp.id, o.min_nights, o.sort_order
  from (
    values
      (
        'alpin-fruehbucher', 3, 1,
        'SAVER',
        jsonb_build_object('de','Alpin Frühbucher','en','Alpine early bird','tr','Alpin erken rezervasyon'),
        jsonb_build_object(
          'de','Wer früh plant, zahlt weniger: reduzierte Rate mit Frühstück ab drei Nächten.',
          'en','Plan early, pay less: a reduced rate with breakfast from three nights.',
          'tr','Erken planlayana indirim: üç geceden itibaren kahvaltı dahil indirimli fiyat.'
        ),
        jsonb_build_object('de','Frühbucher','en','Early bird','tr','Erken rezervasyon'),
        jsonb_build_object(
          'de','Buchbar bis 30 Tage vor Anreise, begrenztes Kontingent.',
          'en','Bookable up to 30 days before arrival, limited allotment.',
          'tr','Girişten 30 gün öncesine kadar, sınırlı kontenjan.'
        )
      ),
      (
        'alpin-spa-paket', 2, 2,
        'WELLNESS',
        jsonb_build_object('de','Alpin Spa-Paket','en','Alpine spa package','tr','Alpin spa paketi'),
        jsonb_build_object(
          'de','Halbpension, Spa-Zugang und eine Anwendung pro Person – zwei Nächte genügen.',
          'en','Half board, spa access and one treatment per person — two nights are enough.',
          'tr','Yarım pansiyon, spa erişimi ve kişi başı bir bakım – iki gece yeterli.'
        ),
        jsonb_build_object('de','Spa','en','Spa','tr','Spa'),
        jsonb_build_object(
          'de','Anwendungstermine nach Verfügbarkeit, Spa ab 16 Jahren.',
          'en','Treatment slots subject to availability, spa from age 16.',
          'tr','Bakım saatleri müsaitliğe bağlıdır, spa 16 yaş ve üzeri.'
        )
      ),
      (
        'familienzeit', 2, 3,
        'FAMILY',
        jsonb_build_object('de','Familienzeit','en','Family time','tr','Aile zamanı'),
        jsonb_build_object(
          'de','Halbpension für alle, Kinderclub inklusive und Kinderpreise nach Alter.',
          'en','Half board for everyone, kids'' club included and children''s rates by age.',
          'tr','Herkese yarım pansiyon, çocuk kulübü dahil ve yaşa göre çocuk fiyatları.'
        ),
        jsonb_build_object('de','Familie','en','Family','tr','Aile'),
        jsonb_build_object(
          'de','Kinderclub täglich 9–17 Uhr, Kinderpreise laut Altersstaffel.',
          'en','Kids'' club daily 9 am–5 pm, children''s rates per age band.',
          'tr','Çocuk kulübü her gün 09:00–17:00, çocuk fiyatları yaş aralığına göre.'
        )
      )
  ) as o(slug, min_nights, sort_order, plan_code, title, description, badge, terms)
  join public.rate_plans rp on rp.hotel_id = v_hotel_id and rp.code = o.plan_code and rp.active
  on conflict do nothing;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 5) The hotel's platform hostname. Left UNVERIFIED on purpose: a domain only
  --    routes (and only becomes the canonical URL) once DNS actually points at
  --    the deployment. Flip `verified` to true after the wildcard *.fures.tech
  --    (or the hotel's own domain) is live.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_domains (hotel_id, hostname, is_primary, verified)
  values (v_hotel_id, 'alpin-panorama.fures.tech', false, false)
  on conflict do nothing;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 6) So booking notifications have a recipient in the demo tenant (only when
  --    the hotel has none configured yet — never overwrites a real address).
  -- ───────────────────────────────────────────────────────────────────────────
  update public.hotels
  set contact_email = 'demo@fures.tech'
  where id = v_hotel_id and (contact_email is null or contact_email = '');

  raise notice 'demo website seeded for hotel %', v_hotel_id;
end $$;
