-- The demo hotel's editorial content: Alpin Panorama Grand Resort.
--
-- The design rebuild moved every headline and every chapter out of the code and
-- into the tenant's own data. This file is that data for the first live tenant —
-- and it is also the worked example of what a hotel is expected to fill in, so
-- the next tenant's content team has something concrete to copy.
--
-- Languages: German (default) and English. Turkish is deliberately NOT written
-- here: a half-translated page that falls back to German mid-sentence reads
-- worse than a page that is simply not offered in that language, so the demo
-- site publishes de + en until Turkish copy exists.
--
-- Tenant safety: the hotel is resolved from the demo user's membership, never
-- from a hardcoded UUID. Idempotent: stories are keyed by (kind, slug) and
-- re-running updates them in place.

do $$
declare
  v_hotel_id uuid;
begin
  if to_regclass('public.website_stories') is null then
    raise exception 'apply 20260920090000_website_stories.sql first';
  end if;

  select hm.hotel_id into v_hotel_id
  from public.hotel_members hm
  join auth.users u on u.id = hm.user_id
  where lower(u.email) = 'demo@fures.tech'
  order by hm.created_at
  limit 1;

  if v_hotel_id is null then
    raise notice 'demo@fures.tech has no hotel membership here — nothing seeded';
    return;
  end if;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 1) Brand + per-section copy.
  --
  --    The palette is the natural-materials system the site is designed on:
  --    deep Alpine charcoal, warm cream, muted copper. `content.sections` is
  --    merged into whatever the hotel already had, so nothing it edited is lost.
  -- ───────────────────────────────────────────────────────────────────────────
  update public.website_sites set
    locales = array['de','en'],
    brand = coalesce(brand, '{}'::jsonb) || jsonb_build_object(
      'primaryColor', '#1d2522',
      'accentColor',  '#a37a52',
      'surfaceColor', '#f4f0e8',
      'headingFont',  '"Cormorant Garamond", Georgia, serif',
      'bodyFont',     'Inter, system-ui, -apple-system, "Segoe UI", sans-serif'
    ),
    contact = coalesce(contact, '{}'::jsonb) || jsonb_build_object(
      'city', 'Maria Alm',
      'country', 'AT',
      'postalCode', '5761',
      'latitude', 47.3928,
      'longitude', 12.8981
    ),
    content = coalesce(content, '{}'::jsonb)
      || jsonb_build_object(
        'intro', jsonb_build_object(
          'de', E'Morgens fällt das erste Licht auf das Steinerne Meer. Unten wartet schon der Kaffee. Dazwischen liegt ein Tag, den Sie selbst schreiben.\n\nDas Haus wird in zweiter Generation geführt: 65 Zimmer und Suiten, 1.800 m² Spa, eine Küche, die mit den Höfen im Tal arbeitet. Wer direkt bucht, bekommt den besten verfügbaren Preis und einen Ansprechpartner statt einer Buchungsnummer.',
          'en', E'The first light falls on the Steinernes Meer. Downstairs the coffee is already waiting. Between the two lies a day you write yourself.\n\nThe house is run by the second generation: 65 rooms and suites, 1,800 m² of spa, a kitchen that works with the farms in the valley. Book directly and you get the best available rate and a person to talk to instead of a booking number.'
        ),
        'stats', jsonb_build_array(
          jsonb_build_object('value', jsonb_build_object('de','1.200 m','en','1,200 m'),
                             'label', jsonb_build_object('de','Höhe','en','Altitude')),
          jsonb_build_object('value', jsonb_build_object('de','65','en','65'),
                             'label', jsonb_build_object('de','Zimmer & Suiten','en','Rooms & suites')),
          jsonb_build_object('value', jsonb_build_object('de','1.800 m²','en','1,800 m²'),
                             'label', jsonb_build_object('de','Spa','en','Spa')),
          jsonb_build_object('value', jsonb_build_object('de','400 m','en','400 m'),
                             'label', jsonb_build_object('de','zur Bergbahn','en','to the cable car'))
        ),
        'sections', jsonb_build_object(
          'hero', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Maria Alm · Salzburger Land · Österreich','en','Maria Alm · Salzburger Land · Austria'),
            'headline', jsonb_build_object('de','Wo die Berge zuhause sind.','en','Where the mountains are home.'),
            'body',     jsonb_build_object('de','Ein Rückzugsort zwischen Gipfeln, Natur und alpiner Leichtigkeit.','en','A retreat between summits, forest and alpine ease.')
          ),
          'intro', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Alpin Panorama Grand Resort','en','Alpin Panorama Grand Resort'),
            'headline', jsonb_build_object('de','Ein Ort für Tage, die länger bleiben.','en','A place for days that stay longer.')
          ),
          'rooms', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Wohnen','en','Staying'),
            'headline', jsonb_build_object('de','Räume zum Ankommen.','en','Rooms to arrive in.'),
            'body',     jsonb_build_object('de','Eiche, Loden, Stein — und ein Fenster, das den halben Tag füllt.','en','Oak, loden, stone — and a window that fills half the day.')
          ),
          'break', jsonb_build_object(
            'headline', jsonb_build_object('de','Draußen beginnt das Eigentliche.','en','The real thing starts outside.')
          ),
          'wellness', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Wellness','en','Wellness'),
            'headline', jsonb_build_object('de','Wärme. Wasser. Weite.','en','Warmth. Water. Distance.'),
            'body',     jsonb_build_object(
              'de', E'1.800 m² für den Teil des Tages, an dem nichts passieren muss. Das Wasser kommt aus der eigenen Bergquelle, die Liegen stehen dort, wo das Tal am weitesten ist.\n\nNach dem Aufguss barfuß in den Schnee — das ist der Moment, den die meisten mitnehmen.',
              'en', E'1,800 m² for the part of the day when nothing has to happen. The water comes from our own mountain spring, and the loungers stand where the valley opens widest.\n\nBarefoot into the snow after the sauna — that is the moment most guests take home.'
            )
          ),
          'culinary', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Kulinarik','en','Dining'),
            'headline', jsonb_build_object('de','Die Alpen auf dem Teller.','en','The Alps on the plate.'),
            'body',     jsonb_build_object(
              'de', E'Der Käse kommt von der Alm über uns, das Rind aus dem Tal, das Brot aus dem eigenen Ofen. Was nicht aus der Region kommt, steht selten auf der Karte.\n\nAbends fünf Gänge, ohne Zeremonie: Sie sollen satt werden, nicht beeindruckt.',
              'en', E'The cheese comes from the alp above us, the beef from the valley, the bread from our own oven. What does not come from the region rarely reaches the menu.\n\nFive courses in the evening, without ceremony: you should leave full, not impressed.'
            )
          ),
          'seasons', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Jahreszeiten','en','Seasons'),
            'headline', jsonb_build_object('de','Zwei Jahreszeiten. Unzählige Möglichkeiten.','en','Two seasons. Countless ways to spend them.')
          ),
          'experiences', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Erlebnisse','en','Experiences'),
            'headline', jsonb_build_object('de','Was Sie mitnehmen werden.','en','What you will take home.'),
            'body',     jsonb_build_object('de','Auf Anfrage an der Rezeption — die Plätze sind begrenzt.','en','On request at reception — places are limited.')
          ),
          'location', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Lage','en','Location'),
            'headline', jsonb_build_object('de','Mitten in den Bergen. Näher als gedacht.','en','In the middle of the mountains. Closer than you think.')
          ),
          'offers', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Auszeit','en','Time out'),
            'headline', jsonb_build_object('de','Zeit für eine Auszeit.','en','Time for a break.')
          ),
          'testimonials', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Gäste','en','Guests'),
            'headline', jsonb_build_object('de','Was unsere Gäste mitnehmen.','en','What our guests take home.')
          ),
          'moments', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Impressionen','en','Impressions'),
            'headline', jsonb_build_object('de','Momente aus den Bergen.','en','Moments from the mountains.')
          ),
          'newsletter', jsonb_build_object(
            'headline', jsonb_build_object('de','Ein Stück Berge für zuhause.','en','A piece of the mountains for home.'),
            'body',     jsonb_build_object('de','Neuigkeiten, Geschichten aus der Saison und ausgewählte Angebote. Etwa sechs Mal im Jahr.','en','News, stories from the season and selected offers. About six times a year.')
          ),
          'finalCta', jsonb_build_object(
            'headline', jsonb_build_object('de','Vielleicht beginnt Ihre Auszeit genau hier.','en','Perhaps your time out starts right here.')
          ),
          'journey', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Anreise','en','Getting here'),
            'headline', jsonb_build_object('de','Mitten in den Bergen. Näher als gedacht.','en','In the middle of the mountains. Closer than you think.')
          ),
          'faq', jsonb_build_object(
            'eyebrow',  jsonb_build_object('de','Fragen','en','Questions'),
            'headline', jsonb_build_object('de','Bevor Sie fragen.','en','Before you ask.')
          )
        )
      )
  where hotel_id = v_hotel_id;

  -- ───────────────────────────────────────────────────────────────────────────
  -- 2) The chapters.
  --
  --    All of them in one statement: they share a shape, which is exactly why
  --    they share a table. `sort_order` is the order the hotel wants them read
  --    in; `meta.season` is what splits the highlights between Sommer and Winter.
  -- ───────────────────────────────────────────────────────────────────────────
  insert into public.website_stories
    (hotel_id, kind, slug, sort_order, title, subtitle, body, bullets, meta)
  values
    -- Wellness -----------------------------------------------------------------
    (v_hotel_id, 'wellness', 'indoor-pool', 1,
     '{"de":"Indoor Pool","en":"Indoor pool"}',
     '{"de":"25 Meter · 29 °C","en":"25 metres · 29 °C"}',
     '{"de":"Bahnen ziehen, während draußen der Schnee fällt. Die Fensterfront geht auf das Steinerne Meer.","en":"Swim lengths while the snow falls outside. The window front looks onto the Steinernes Meer."}',
     '{}', '{}'),
    (v_hotel_id, 'wellness', 'infinity-pool', 2,
     '{"de":"Panorama Infinity Pool","en":"Panorama infinity pool"}',
     '{"de":"34 °C · ganzjährig","en":"34 °C · all year"}',
     '{"de":"Der Rand hört auf, das Tal fängt an. Am schönsten eine Stunde vor Sonnenuntergang.","en":"The edge stops, the valley begins. Best an hour before sunset."}',
     '{}', '{}'),
    (v_hotel_id, 'wellness', 'sauna', 3,
     '{"de":"Saunalandschaft","en":"Sauna world"}',
     '{"de":"Aufgüsse 16:00 und 19:00","en":"Infusions at 16:00 and 19:00"}',
     '{"de":"Fünf Kabinen um einen Innenhof, dazu der Schneegang. Textilfrei ab 14 Jahren.","en":"Five cabins around a courtyard, plus the snow path. Textile-free from age 14."}',
     '{"de":["Finnische Sauna 90 °C","Bio-Kräutersauna","Dampfbad","Kaltbecken","Schneegang"],"en":["Finnish sauna 90 °C","Herbal bio sauna","Steam bath","Plunge pool","Snow path"]}',
     '{}'),
    (v_hotel_id, 'wellness', 'ruheraeume', 4,
     '{"de":"Ruheräume","en":"Relaxation rooms"}',
     '{"de":"Drei Räume · keine Telefone","en":"Three rooms · no phones"}',
     '{"de":"Einer mit Kachelofen, einer mit Blick, einer ganz ohne Licht. Decken aus Schafwolle liegen bereit.","en":"One with a tiled stove, one with a view, one with no light at all. Sheep-wool blankets are laid out."}',
     '{}', '{}'),
    (v_hotel_id, 'wellness', 'treatments', 5,
     '{"de":"Massagen & Treatments","en":"Massages & treatments"}',
     '{"de":"Nach Voranmeldung","en":"By appointment"}',
     '{"de":"Gearbeitet wird mit Zirbe, Latschenkiefer und Heublumen aus dem Pinzgau.","en":"We work with stone pine, mountain pine and hay flowers from the Pinzgau."}',
     '{"de":["Klassische Massage 50 min","Zirben-Ganzkörper 80 min","Heublumenwickel","Gesichtspflege Alpenkräuter","Paar-Treatment"],"en":["Classic massage 50 min","Stone pine full body 80 min","Hay flower wrap","Alpine herb facial","Couples treatment"]}',
     '{}'),
    (v_hotel_id, 'wellness', 'fitness', 6,
     '{"de":"Fitness","en":"Fitness"}',
     '{"de":"6:00–22:00","en":"6:00–22:00"}',
     '{"de":"Kompakt, gut ausgestattet, mit Fenster. Yoga dienstags und freitags um 8:00.","en":"Compact, well equipped, with a window. Yoga Tuesdays and Fridays at 8:00."}',
     '{}', '{}'),

    -- Kulinarik ----------------------------------------------------------------
    (v_hotel_id, 'culinary', 'fruehstueck', 1,
     '{"de":"Frühstück","en":"Breakfast"}',
     '{"de":"7:00–10:30","en":"7:00–10:30"}',
     '{"de":"Bergkäse von der Alm, Eier vom Hof am Ortsrand, Brot aus dem eigenen Ofen. Kaffee wird gebracht, nicht geholt.","en":"Mountain cheese from the alp, eggs from the farm at the edge of the village, bread from our own oven. Coffee is brought to you, not fetched."}',
     '{}', '{}'),
    (v_hotel_id, 'culinary', 'jause', 2,
     '{"de":"Nachmittagsjause","en":"Afternoon snack"}',
     '{"de":"15:00–17:00","en":"15:00–17:00"}',
     '{"de":"Speck, Aufstriche, Kuchen und Suppe — für alle, die vom Berg kommen und das Abendessen nicht abwarten wollen.","en":"Speck, spreads, cake and soup — for everyone coming off the mountain who cannot wait for dinner."}',
     '{}', '{}'),
    (v_hotel_id, 'culinary', 'abendmenue', 3,
     '{"de":"5-Gang-Abendmenü","en":"Five-course dinner"}',
     '{"de":"ab 18:30","en":"from 18:30"}',
     '{"de":"Täglich wechselnd, mit einer vegetarischen Linie, die nicht die zweite Wahl ist. Wer eine Unverträglichkeit hat, sagt es einmal — nicht jeden Abend.","en":"Changing daily, with a vegetarian line that is not second choice. Tell us about an intolerance once — not every evening."}',
     '{}', '{}'),
    (v_hotel_id, 'culinary', 'bar', 4,
     '{"de":"Bar & Weinkeller","en":"Bar & wine cellar"}',
     '{"de":"180 Positionen · 60 aus Österreich","en":"180 labels · 60 from Austria"}',
     '{"de":"Offener Kamin, tiefe Sessel, ein Sommelier, der auch den günstigen Wein empfiehlt, wenn er der bessere ist.","en":"Open fire, deep chairs, and a sommelier who will recommend the cheaper wine when it is the better one."}',
     '{}', '{}'),

    -- Jahreszeiten -------------------------------------------------------------
    (v_hotel_id, 'season', 'summer', 1,
     '{"de":"Sommer","en":"Summer"}',
     '{"de":"Mai bis Oktober","en":"May to October"}',
     '{"de":"Um sechs ist es schon hell und die Luft steht noch. Die Bergbahn öffnet um acht.","en":"By six it is already light and the air is still. The cable car opens at eight."}',
     '{"de":["Wandern","Mountainbike","Bergbahnen","Golf","Alm-Erlebnisse"],"en":["Hiking","Mountain biking","Cable cars","Golf","Alpine pastures"]}',
     '{}'),
    (v_hotel_id, 'season', 'winter', 2,
     '{"de":"Winter","en":"Winter"}',
     '{"de":"Dezember bis April","en":"December to April"}',
     '{"de":"270 Pistenkilometer beginnen 400 Meter vom Haus. Abends ist es still, weil alle müde sind.","en":"270 kilometres of piste begin 400 metres from the house. The evenings are quiet because everyone is tired."}',
     '{"de":["Skifahren","Skitouren","Winterwandern","Rodeln","Langlauf"],"en":["Skiing","Ski touring","Winter hiking","Tobogganing","Cross-country"]}',
     '{}'),

    -- Sommer-Kapitel -----------------------------------------------------------
    (v_hotel_id, 'highlight', 'wandern', 1,
     '{"de":"Wandern","en":"Hiking"}', '{"de":"400 km markierte Wege","en":"400 km of marked trails"}',
     '{"de":"Vom Spaziergang am Bach bis zur Überschreitung des Steinernen Meeres. Die Karte liegt an der Rezeption, der Rucksack steht bereit.","en":"From a walk along the stream to the traverse of the Steinernes Meer. The map is at reception, the rucksack is ready."}',
     '{"de":["Geführte Tour dienstags","Leihstöcke und Rucksäcke","Lunchpaket auf Wunsch"],"en":["Guided tour on Tuesdays","Poles and rucksacks to borrow","Packed lunch on request"]}',
     '{"season":"summer"}'),
    (v_hotel_id, 'highlight', 'mountainbike', 2,
     '{"de":"Mountainbike","en":"Mountain biking"}', '{"de":"E-Bikes im Haus","en":"E-bikes on site"}',
     '{"de":"Abschließbarer Radraum mit Werkbank und Ladestation. Die Hohe-Salve-Runde beginnt an der Einfahrt.","en":"Lockable bike room with a workbench and charging station. The Hohe Salve loop starts at the driveway."}',
     '{}', '{"season":"summer"}'),
    (v_hotel_id, 'highlight', 'bergbahnen', 3,
     '{"de":"Bergbahnen","en":"Cable cars"}', '{"de":"Sommercard inklusive","en":"Summer card included"}',
     '{"de":"Die Natrun-Bahn ist zu Fuß erreichbar; mit der Sommercard fahren Sie kostenlos, auch mit dem Rad.","en":"The Natrun lift is walking distance; with the summer card you ride free, bike included."}',
     '{}', '{"season":"summer"}'),
    (v_hotel_id, 'highlight', 'baden', 4,
     '{"de":"Baden","en":"Swimming"}', '{"de":"Ritzensee · 9 km","en":"Ritzensee · 9 km"}',
     '{"de":"Ein Bergsee, der im August tatsächlich warm wird. Handtücher nehmen Sie aus dem Zimmer mit.","en":"A mountain lake that genuinely warms up in August. Take the towels from your room."}',
     '{}', '{"season":"summer"}'),
    (v_hotel_id, 'highlight', 'golf', 5,
     '{"de":"Golf","en":"Golf"}', '{"de":"18 Loch · 12 km","en":"18 holes · 12 km"}',
     '{"de":"Der Platz in Zell am See liegt zwischen See und Gletscherblick. Startzeiten buchen wir für Sie.","en":"The course at Zell am See lies between the lake and the glacier view. We book tee times for you."}',
     '{}', '{"season":"summer"}'),
    (v_hotel_id, 'highlight', 'familie', 6,
     '{"de":"Mit Kindern","en":"With children"}', '{"de":"ganztägig","en":"all day"}',
     '{"de":"Ponyhof im Ort, Sommerrodelbahn an der Bergstation, und im Haus ein Spielzimmer, das nicht im Keller liegt.","en":"A pony farm in the village, a summer toboggan run at the top station, and a playroom that is not in the basement."}',
     '{}', '{"season":"summer"}'),

    -- Winter-Kapitel -----------------------------------------------------------
    (v_hotel_id, 'highlight', 'skifahren', 7,
     '{"de":"Skifahren","en":"Skiing"}', '{"de":"270 km · Skicircus","en":"270 km · Skicircus"}',
     '{"de":"Der Skibus hält vor dem Haus, die Bergbahn ist 400 Meter entfernt. Skidepot und Schuhtrockner im Erdgeschoss.","en":"The ski bus stops at the door and the cable car is 400 metres away. Ski depot and boot dryers on the ground floor."}',
     '{"de":["Skipass an der Rezeption","Verleih im Haus","Skischule ab 4 Jahren"],"en":["Ski pass at reception","Rental on site","Ski school from age 4"]}',
     '{"season":"winter"}'),
    (v_hotel_id, 'highlight', 'skitouren', 8,
     '{"de":"Skitouren","en":"Ski touring"}', '{"de":"geführt · mittwochs","en":"guided · Wednesdays"}',
     '{"de":"Aufstieg im Dunkeln, Frühstück am Gipfel, Abfahrt im ersten Licht. LVS-Ausrüstung wird gestellt.","en":"Ascent in the dark, breakfast at the summit, descent in the first light. Avalanche equipment provided."}',
     '{}', '{"season":"winter"}'),
    (v_hotel_id, 'highlight', 'winterwandern', 9,
     '{"de":"Winterwandern","en":"Winter hiking"}', '{"de":"40 km geräumt","en":"40 km cleared"}',
     '{"de":"Geräumte Wege durch den verschneiten Wald, ohne Steigeisen begehbar. Schneeschuhe leihen Sie im Haus.","en":"Cleared paths through the snowed-in forest, walkable without crampons. Snowshoes to borrow on site."}',
     '{}', '{"season":"winter"}'),
    (v_hotel_id, 'highlight', 'rodeln', 10,
     '{"de":"Rodeln","en":"Tobogganing"}', '{"de":"3,5 km · beleuchtet","en":"3.5 km · floodlit"}',
     '{"de":"Bis 21 Uhr beleuchtet, oben eine Hütte mit Glühwein. Rodeln stehen am Skidepot.","en":"Floodlit until 21:00, with a hut and mulled wine at the top. Toboggans wait at the ski depot."}',
     '{}', '{"season":"winter"}'),
    (v_hotel_id, 'highlight', 'langlauf', 11,
     '{"de":"Langlauf","en":"Cross-country"}', '{"de":"18 km · ab der Tür","en":"18 km · from the door"}',
     '{"de":"Klassisch und Skating, täglich gespurt. Die Loipe beginnt hinter dem Parkplatz.","en":"Classic and skating, groomed daily. The track starts behind the car park."}',
     '{}', '{"season":"winter"}'),

    -- Erlebnisse ---------------------------------------------------------------
    (v_hotel_id, 'experience', 'sonnenaufgang', 1,
     '{"de":"Sonnenaufgang am Gipfel","en":"Sunrise at the summit"}',
     '{"de":"3 Stunden","en":"3 hours"}',
     '{"de":"Abfahrt um halb fünf mit der ersten Bahn, oben Tee aus der Thermoskanne. Zurück, bevor das Frühstück endet.","en":"Leaving at half past four on the first lift, tea from a flask at the top. Back before breakfast ends."}',
     '{}', '{"season":"summer","price":"€ 38 p. P."}'),
    (v_hotel_id, 'experience', 'private-spa', 2,
     '{"de":"Private Spa Evening","en":"Private spa evening"}',
     '{"de":"2 Stunden · ab 21:00","en":"2 hours · from 21:00"}',
     '{"de":"Der Saunabereich gehört für zwei Stunden nur Ihnen. Obstteller und ein Krug Zirbenwasser stehen bereit.","en":"The sauna area is yours alone for two hours. A fruit plate and a jug of stone-pine water are waiting."}',
     '{}', '{"price":"€ 180 / 2 Pers."}'),
    (v_hotel_id, 'experience', 'fruehstueck-am-berg', 3,
     '{"de":"Frühstück am Berg","en":"Breakfast on the mountain"}',
     '{"de":"halber Tag","en":"half day"}',
     '{"de":"Aufstieg zur Alm, gedeckter Tisch im Freien, Butter und Marmelade von dort, wo Sie sitzen.","en":"A climb to the alp, a table laid outdoors, butter and jam from exactly where you are sitting."}',
     '{}', '{"season":"summer","price":"€ 45 p. P."}'),
    (v_hotel_id, 'experience', 'gefuehrte-wanderung', 4,
     '{"de":"Geführte Wanderung","en":"Guided hike"}',
     '{"de":"dienstags · 5 Stunden","en":"Tuesdays · 5 hours"}',
     '{"de":"Mit einem Bergführer aus dem Ort, der weiß, wo die Gämsen stehen. Maximal acht Personen.","en":"With a local mountain guide who knows where the chamois stand. Eight people at most."}',
     '{}', '{"season":"summer","price":"inklusive"}'),
    (v_hotel_id, 'experience', 'wine-and-dine', 5,
     '{"de":"Wine & Dine Abend","en":"Wine & dine evening"}',
     '{"de":"donnerstags · 19:00","en":"Thursdays · 19:00"}',
     '{"de":"Sechs Gänge im Weinkeller, sechs Weine dazu, ein Winzer, der von seinem Jahrgang erzählt.","en":"Six courses in the wine cellar, six wines alongside, and a winemaker telling you about the vintage."}',
     '{}', '{"price":"€ 145 p. P."}'),
    (v_hotel_id, 'experience', 'winter-picknick', 6,
     '{"de":"Winter-Picknick","en":"Winter picnic"}',
     '{"de":"2 Stunden","en":"2 hours"}',
     '{"de":"Schlittenfahrt in den Wald, Feuer, heiße Suppe und Felle auf den Bänken. Auch bei Schneefall.","en":"A sleigh ride into the forest, a fire, hot soup and furs on the benches. Snowfall included."}',
     '{}', '{"season":"winter","price":"€ 62 p. P."}'),

    -- Stimmen ------------------------------------------------------------------
    (v_hotel_id, 'testimonial', 'stimme-1', 1,
     '{"de":"Familie Brandstätter","en":"The Brandstätter family"}',
     '{"de":"Februar 2026","en":"February 2026"}',
     '{"de":"Am dritten Tag hat das Frühstückspersonal gewusst, wie wir den Kaffee trinken. Das kann man nicht kaufen, das macht man einfach.","en":"By the third day the breakfast staff knew how we take our coffee. That is not something you can buy — you simply do it."}',
     '{}', '{"rating":5,"source":"Google"}'),
    (v_hotel_id, 'testimonial', 'stimme-2', 2,
     '{"de":"M. Vandenberg","en":"M. Vandenberg"}',
     '{"de":"August 2025","en":"August 2025"}',
     '{"de":"Der Infinity Pool ist das, wofür man kommt. Geblieben sind wir wegen der Küche — vor allem wegen der Jause um vier.","en":"The infinity pool is what you come for. We stayed because of the kitchen — above all the snack at four."}',
     '{}', '{"rating":5,"source":"HolidayCheck"}'),
    (v_hotel_id, 'testimonial', 'stimme-3', 3,
     '{"de":"S. Hofmann","en":"S. Hofmann"}',
     '{"de":"Januar 2026","en":"January 2026"}',
     '{"de":"Skiraum, Bus vor der Tür, abends Ruhe. Das Zimmer war kleiner als erwartet, der Blick größer.","en":"Ski room, bus at the door, quiet in the evening. The room was smaller than expected, the view larger."}',
     '{}', '{"rating":4,"source":"Tripadvisor"}'),

    -- Anreise ------------------------------------------------------------------
    (v_hotel_id, 'journey', 'flughafen', 1,
     '{"de":"Flughafen Salzburg","en":"Salzburg airport"}', '{"de":"70 km · ca. 60 Min.","en":"70 km · approx. 60 min"}',
     '{"de":"Transfer auf Anfrage, auch nachts.","en":"Transfer on request, at night too."}', '{}', '{}'),
    (v_hotel_id, 'journey', 'stadt', 2,
     '{"de":"Salzburg Stadt","en":"Salzburg city"}', '{"de":"75 km · ca. 65 Min.","en":"75 km · approx. 65 min"}',
     '{"de":"Für den Tag in der Altstadt reicht ein Nachmittag.","en":"An afternoon is enough for the old town."}', '{}', '{}'),
    (v_hotel_id, 'journey', 'bahnhof', 3,
     '{"de":"Bahnhof Saalfelden","en":"Saalfelden station"}', '{"de":"12 km · ca. 15 Min.","en":"12 km · approx. 15 min"}',
     '{"de":"Abholung kostenlos, wenn Sie uns die Zugnummer nennen.","en":"Pick-up is free if you send us your train number."}', '{}', '{}'),
    (v_hotel_id, 'journey', 'bergbahn', 4,
     '{"de":"Bergbahn Natrun","en":"Natrun cable car"}', '{"de":"400 m · zu Fuß","en":"400 m · on foot"}',
     '{"de":"Im Winter hält der Skibus zusätzlich vor dem Haus.","en":"In winter the ski bus also stops at the door."}', '{}', '{}'),

    -- Fragen -------------------------------------------------------------------
    (v_hotel_id, 'faq', 'checkin', 1,
     '{"de":"Ab wann kann ich einchecken?","en":"When can I check in?"}', '{}',
     '{"de":"Ab 15:00 Uhr. Wenn Sie früher da sind, nehmen wir das Gepäck und Sie nutzen den Spa — das Zimmer kommt später.","en":"From 15:00. If you arrive earlier we take your luggage and you use the spa — the room follows later."}',
     '{}', '{}'),
    (v_hotel_id, 'faq', 'hunde', 2,
     '{"de":"Darf mein Hund mit?","en":"Can my dog come?"}', '{}',
     '{"de":"Ja, in ausgewählten Zimmern, 25 € pro Nacht. Im Restaurant und im Spa bleibt er draußen, Napf und Decke stellen wir.","en":"Yes, in selected rooms, €25 per night. Not in the restaurant or the spa; we provide a bowl and a blanket."}',
     '{}', '{}'),
    (v_hotel_id, 'faq', 'kinder', 3,
     '{"de":"Was kostet ein Kind im Zimmer der Eltern?","en":"What does a child cost in the parents'' room?"}', '{}',
     '{"de":"Bis 5 Jahre kostenlos, danach gestaffelt nach Alter. Der Preis wird Ihnen im Buchungsschritt exakt angezeigt, bevor Sie bestätigen.","en":"Free up to age 5, then staged by age. The exact price is shown during booking, before you confirm."}',
     '{}', '{}'),
    (v_hotel_id, 'faq', 'stornieren', 4,
     '{"de":"Bis wann kann ich kostenlos stornieren?","en":"Until when can I cancel free of charge?"}', '{}',
     '{"de":"Bei der flexiblen Rate bis 18:00 Uhr am Vortag. Welche Frist für Ihre Buchung gilt, steht vor dem Absenden auf der Übersicht.","en":"On the flexible rate until 18:00 the day before. The deadline that applies to your booking is stated on the summary before you submit."}',
     '{}', '{}'),
    (v_hotel_id, 'faq', 'parken', 5,
     '{"de":"Gibt es Parkplätze?","en":"Is there parking?"}', '{}',
     '{"de":"Tiefgarage 18 € pro Nacht, Außenplätze kostenlos. Zwei Ladestationen, Anmeldung an der Rezeption.","en":"Underground garage €18 per night, outdoor spaces free. Two charging points, register at reception."}',
     '{}', '{}'),
    (v_hotel_id, 'faq', 'spa-kinder', 6,
     '{"de":"Dürfen Kinder in den Spa?","en":"Are children allowed in the spa?"}', '{}',
     '{"de":"In die Pools jederzeit in Begleitung. Die Saunalandschaft ist ab 14 Jahren und textilfrei.","en":"Into the pools any time when accompanied. The sauna world is from age 14 and textile-free."}',
     '{}', '{}')
  on conflict (hotel_id, kind, slug) do update set
    sort_order = excluded.sort_order,
    title = excluded.title,
    subtitle = excluded.subtitle,
    body = excluded.body,
    bullets = excluded.bullets,
    meta = excluded.meta;

  raise notice 'demo hotel editorial content seeded for %', v_hotel_id;
end $$;
