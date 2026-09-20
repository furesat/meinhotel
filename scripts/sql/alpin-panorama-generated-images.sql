-- AI-generated demo photographs; existing user-supplied photographs are preserved.
-- Apply only after all /images/alpin-panorama/*.webp assets are deployed.
-- Data-only, idempotent seed for the explicitly identified fictional demo tenant.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.website_sites WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-panorama') THEN
    RAISE EXCEPTION 'Expected Alpin Panorama demo tenant not found';
  END IF;
END $$;

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','hero',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/exterior.webp','{"de":"Alpines Resort mit Holzfassade vor den Bergen (KI-Demobild)","en":"Alpine resort with timber facade and mountains (AI demo image)","tr":"Dağların önünde ahşap cepheli Alp oteli (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='hero' AND url='https://app.fures.tech/images/alpin-panorama/exterior.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','hero',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/summer.webp','{"de":"Sommerlicher Bergpfad im Morgenlicht (KI-Demobild)","en":"Summer mountain trail in morning light (AI demo image)","tr":"Sabah ışığında yazlık dağ patikası (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,1
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='hero' AND url='https://app.fures.tech/images/alpin-panorama/summer.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','hero',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/infinity-pool.webp','{"de":"Infinity Pool über dem Alpental (KI-Demobild)","en":"Infinity pool above the alpine valley (AI demo image)","tr":"Alp vadisine bakan sonsuzluk havuzu (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,2
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='hero' AND url='https://app.fures.tech/images/alpin-panorama/infinity-pool.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/exterior.webp','{"de":"Alpines Resort mit Holzfassade vor den Bergen (KI-Demobild)","en":"Alpine resort with timber facade and mountains (AI demo image)","tr":"Dağların önünde ahşap cepheli Alp oteli (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/exterior.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/double.webp','{"de":"Doppelzimmer mit Zirbenholz und Waldblick (KI-Demobild)","en":"Swiss pine double room with forest view (AI demo image)","tr":"Çam ahşaplı ve orman manzaralı çift kişilik oda (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,1
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/double.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/comfort.webp','{"de":"Komfortzimmer mit Sitzecke und Südbalkon (KI-Demobild)","en":"Comfort room with seating area and south balcony (AI demo image)","tr":"Oturma köşesi ve güney balkonlu konfor oda (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,2
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/comfort.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/deluxe.webp','{"de":"Panorama Deluxe mit Bergblick und freistehender Badewanne (KI-Demobild)","en":"Panorama Deluxe with mountain view and freestanding bath (AI demo image)","tr":"Dağ manzaralı ve bağımsız küvetli Panorama Deluxe (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,3
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/deluxe.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/junior.webp','{"de":"Junior Suite mit getrenntem Wohn- und Schlafbereich (KI-Demobild)","en":"Junior suite with separate living and sleeping areas (AI demo image)","tr":"Ayrı oturma ve yatak bölümlü Junior Süit (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,4
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/junior.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/penthouse.webp','{"de":"Penthouse mit Kamin und privater Dachterrasse (KI-Demobild)","en":"Penthouse with fireplace and private roof terrace (AI demo image)","tr":"Şömineli ve özel çatı teraslı penthouse (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,5
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/penthouse.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/indoor-pool.webp','{"de":"Innenpool mit Panoramafenstern (KI-Demobild)","en":"Indoor pool with panorama windows (AI demo image)","tr":"Panoramik pencereli kapalı havuz (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,6
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/indoor-pool.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/infinity-pool.webp','{"de":"Infinity Pool über dem Alpental (KI-Demobild)","en":"Infinity pool above the alpine valley (AI demo image)","tr":"Alp vadisine bakan sonsuzluk havuzu (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,7
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/infinity-pool.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/sauna.webp','{"de":"Zirbensauna mit Bergpanorama (KI-Demobild)","en":"Swiss pine sauna with mountain panorama (AI demo image)","tr":"Dağ manzaralı çam ahşaplı sauna (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,8
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/sauna.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/relaxation.webp','{"de":"Ruheraum mit Liegen und Kachelofen (KI-Demobild)","en":"Relaxation room with loungers and tiled stove (AI demo image)","tr":"Şezlonglu ve çini sobalı dinlenme alanı (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,9
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/relaxation.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/treatments.webp','{"de":"Alpiner Massageraum mit Naturmaterialien (KI-Demobild)","en":"Alpine treatment room with natural materials (AI demo image)","tr":"Doğal malzemelerle tasarlanmış Alp masaj odası (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,10
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/treatments.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/fitness.webp','{"de":"Fitnessraum mit Bergblick (KI-Demobild)","en":"Fitness room with mountain view (AI demo image)","tr":"Dağ manzaralı spor salonu (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,11
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/fitness.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/breakfast.webp','{"de":"Regionales Frühstück am Panoramafenster (KI-Demobild)","en":"Regional breakfast by the panorama window (AI demo image)","tr":"Panoramik pencere yanında yöresel kahvaltı (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,12
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/breakfast.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/jause.webp','{"de":"Alpine Nachmittagsjause mit Brot und Bergkäse (KI-Demobild)","en":"Alpine afternoon snack with bread and mountain cheese (AI demo image)","tr":"Ekmek ve dağ peyniriyle Alp ikindi sofrası (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,13
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/jause.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/dinner.webp','{"de":"Regionales Abendmenü im Panoramarestaurant (KI-Demobild)","en":"Regional dinner in the panorama restaurant (AI demo image)","tr":"Panorama restoranda yöresel akşam yemeği (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,14
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/dinner.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/bar.webp','{"de":"Bar und Weinkeller mit offenem Kamin (KI-Demobild)","en":"Bar and wine cellar with an open fireplace (AI demo image)","tr":"Şömineli bar ve şarap mahzeni (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,15
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/bar.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/summer.webp','{"de":"Sommerlicher Bergpfad im Morgenlicht (KI-Demobild)","en":"Summer mountain trail in morning light (AI demo image)","tr":"Sabah ışığında yazlık dağ patikası (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,16
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/summer.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/winter.webp','{"de":"Verschneite Skipiste mit Bergpanorama (KI-Demobild)","en":"Snow-covered ski slope with mountain panorama (AI demo image)","tr":"Dağ manzaralı karlı kayak pisti (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,17
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/winter.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/mountain-breakfast.webp','{"de":"Frühstück auf der Alm (KI-Demobild)","en":"Breakfast at an alpine hut (AI demo image)","tr":"Dağ kulübesinde kahvaltı (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,18
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/mountain-breakfast.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/hiking.webp','{"de":"Geführte Wanderung auf einem Almenweg (KI-Demobild)","en":"Guided hike on an alpine meadow trail (AI demo image)","tr":"Alp yaylasında rehberli yürüyüş (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,19
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/hiking.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/winter-picnic.webp','{"de":"Winterpicknick mit Schlitten und heißer Suppe (KI-Demobild)","en":"Winter picnic with a sled and hot soup (AI demo image)","tr":"Kızak ve sıcak çorbayla kış pikniği (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,20
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/winter-picnic.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/lake.webp','{"de":"Klarer Bergsee mit Badesteg (KI-Demobild)","en":"Clear mountain lake with a bathing jetty (AI demo image)","tr":"İskeleli berrak dağ gölü (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,21
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/lake.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/golf.webp','{"de":"Golfplatz zwischen See und Bergen (KI-Demobild)","en":"Golf course between lake and mountains (AI demo image)","tr":"Göl ve dağlar arasında golf sahası (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,22
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/golf.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/bike.webp','{"de":"Mountainbikes an einer Almhütte (KI-Demobild)","en":"Mountain bikes beside an alpine hut (AI demo image)","tr":"Dağ kulübesi yanında dağ bisikletleri (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,23
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/bike.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/winter-trail.webp','{"de":"Langlaufloipe und Winterweg im Wald (KI-Demobild)","en":"Cross-country ski trail and winter forest path (AI demo image)","tr":"Ormanda kayaklı koşu parkuru ve kış yolu (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,24
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/winter-trail.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/family.webp','{"de":"Heller Kinderclub mit Holzspielzeug (KI-Demobild)","en":"Bright kids club with wooden toys (AI demo image)","tr":"Ahşap oyuncaklı aydınlık çocuk kulübü (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,25
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/family.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/cable-car.webp','{"de":"Bergbahn über grünen Almwiesen (KI-Demobild)","en":"Cable car above green alpine meadows (AI demo image)","tr":"Yeşil Alp yaylalarının üzerinde teleferik (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,26
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/cable-car.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','gallery',NULL::uuid,'https://app.fures.tech/images/alpin-panorama/ski-touring.webp','{"de":"Skitour im ersten Morgenlicht (KI-Demobild)","en":"Ski touring in the first morning light (AI demo image)","tr":"Günün ilk ışığında kayak turu (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,27
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='gallery' AND url='https://app.fures.tech/images/alpin-panorama/ski-touring.webp' AND room_type_id IS NOT DISTINCT FROM NULL::uuid);

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','room',(SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-doppelzimmer'),'https://app.fures.tech/images/alpin-panorama/double.webp','{"de":"Doppelzimmer mit Zirbenholz und Waldblick (KI-Demobild)","en":"Swiss pine double room with forest view (AI demo image)","tr":"Çam ahşaplı ve orman manzaralı çift kişilik oda (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='room' AND url='https://app.fures.tech/images/alpin-panorama/double.webp' AND room_type_id IS NOT DISTINCT FROM (SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-doppelzimmer'));

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','room',(SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-komfortzimmer'),'https://app.fures.tech/images/alpin-panorama/comfort.webp','{"de":"Komfortzimmer mit Sitzecke und Südbalkon (KI-Demobild)","en":"Comfort room with seating area and south balcony (AI demo image)","tr":"Oturma köşesi ve güney balkonlu konfor oda (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='room' AND url='https://app.fures.tech/images/alpin-panorama/comfort.webp' AND room_type_id IS NOT DISTINCT FROM (SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-komfortzimmer'));

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','room',(SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='panorama-deluxe'),'https://app.fures.tech/images/alpin-panorama/deluxe.webp','{"de":"Panorama Deluxe mit Bergblick und freistehender Badewanne (KI-Demobild)","en":"Panorama Deluxe with mountain view and freestanding bath (AI demo image)","tr":"Dağ manzaralı ve bağımsız küvetli Panorama Deluxe (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='room' AND url='https://app.fures.tech/images/alpin-panorama/deluxe.webp' AND room_type_id IS NOT DISTINCT FROM (SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='panorama-deluxe'));

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','room',(SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='junior-suite-alpenblick'),'https://app.fures.tech/images/alpin-panorama/junior.webp','{"de":"Junior Suite mit getrenntem Wohn- und Schlafbereich (KI-Demobild)","en":"Junior suite with separate living and sleeping areas (AI demo image)","tr":"Ayrı oturma ve yatak bölümlü Junior Süit (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='room' AND url='https://app.fures.tech/images/alpin-panorama/junior.webp' AND room_type_id IS NOT DISTINCT FROM (SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='junior-suite-alpenblick'));

INSERT INTO public.website_media (hotel_id,collection,room_type_id,url,alt,caption,width,height,sort_order)
SELECT '9c1eb562-b1cb-4309-9537-2d81fe8026df','room',(SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='panorama-penthouse-suite'),'https://app.fures.tech/images/alpin-panorama/penthouse.webp','{"de":"Penthouse mit Kamin und privater Dachterrasse (KI-Demobild)","en":"Penthouse with fireplace and private roof terrace (AI demo image)","tr":"Şömineli ve özel çatı teraslı penthouse (yapay zekâ demo görseli)"}'::jsonb,'{"de":"KI-generierte Visualisierung des fiktiven Demo-Hotels","en":"AI-generated visualization of the fictional demo hotel","tr":"Kurgusal demo otelin yapay zekâ ile üretilmiş görseli"}'::jsonb,1536,1024,0
WHERE NOT EXISTS (SELECT 1 FROM public.website_media WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND collection='room' AND url='https://app.fures.tech/images/alpin-panorama/penthouse.webp' AND room_type_id IS NOT DISTINCT FROM (SELECT room_type_id FROM public.website_room_content WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='panorama-penthouse-suite'));

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/indoor-pool.webp',image_alt='{"de":"Innenpool mit Panoramafenstern (KI-Demobild)","en":"Indoor pool with panorama windows (AI demo image)","tr":"Panoramik pencereli kapalı havuz (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='indoor-pool' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/infinity-pool.webp',image_alt='{"de":"Infinity Pool über dem Alpental (KI-Demobild)","en":"Infinity pool above the alpine valley (AI demo image)","tr":"Alp vadisine bakan sonsuzluk havuzu (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='infinity-pool' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/sauna.webp',image_alt='{"de":"Zirbensauna mit Bergpanorama (KI-Demobild)","en":"Swiss pine sauna with mountain panorama (AI demo image)","tr":"Dağ manzaralı çam ahşaplı sauna (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='sauna' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/relaxation.webp',image_alt='{"de":"Ruheraum mit Liegen und Kachelofen (KI-Demobild)","en":"Relaxation room with loungers and tiled stove (AI demo image)","tr":"Şezlonglu ve çini sobalı dinlenme alanı (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='ruheraeume' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/treatments.webp',image_alt='{"de":"Alpiner Massageraum mit Naturmaterialien (KI-Demobild)","en":"Alpine treatment room with natural materials (AI demo image)","tr":"Doğal malzemelerle tasarlanmış Alp masaj odası (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='treatments' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/fitness.webp',image_alt='{"de":"Fitnessraum mit Bergblick (KI-Demobild)","en":"Fitness room with mountain view (AI demo image)","tr":"Dağ manzaralı spor salonu (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='wellness' AND slug='fitness' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/breakfast.webp',image_alt='{"de":"Regionales Frühstück am Panoramafenster (KI-Demobild)","en":"Regional breakfast by the panorama window (AI demo image)","tr":"Panoramik pencere yanında yöresel kahvaltı (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='culinary' AND slug='fruehstueck' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/jause.webp',image_alt='{"de":"Alpine Nachmittagsjause mit Brot und Bergkäse (KI-Demobild)","en":"Alpine afternoon snack with bread and mountain cheese (AI demo image)","tr":"Ekmek ve dağ peyniriyle Alp ikindi sofrası (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='culinary' AND slug='jause' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/dinner.webp',image_alt='{"de":"Regionales Abendmenü im Panoramarestaurant (KI-Demobild)","en":"Regional dinner in the panorama restaurant (AI demo image)","tr":"Panorama restoranda yöresel akşam yemeği (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='culinary' AND slug='abendmenue' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/bar.webp',image_alt='{"de":"Bar und Weinkeller mit offenem Kamin (KI-Demobild)","en":"Bar and wine cellar with an open fireplace (AI demo image)","tr":"Şömineli bar ve şarap mahzeni (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='culinary' AND slug='bar' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/summer.webp',image_alt='{"de":"Sommerlicher Bergpfad im Morgenlicht (KI-Demobild)","en":"Summer mountain trail in morning light (AI demo image)","tr":"Sabah ışığında yazlık dağ patikası (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='season' AND slug='summer' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter.webp',image_alt='{"de":"Verschneite Skipiste mit Bergpanorama (KI-Demobild)","en":"Snow-covered ski slope with mountain panorama (AI demo image)","tr":"Dağ manzaralı karlı kayak pisti (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='season' AND slug='winter' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/summer.webp',image_alt='{"de":"Sommerlicher Bergpfad im Morgenlicht (KI-Demobild)","en":"Summer mountain trail in morning light (AI demo image)","tr":"Sabah ışığında yazlık dağ patikası (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='sonnenaufgang' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/sauna.webp',image_alt='{"de":"Zirbensauna mit Bergpanorama (KI-Demobild)","en":"Swiss pine sauna with mountain panorama (AI demo image)","tr":"Dağ manzaralı çam ahşaplı sauna (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='private-spa' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/mountain-breakfast.webp',image_alt='{"de":"Frühstück auf der Alm (KI-Demobild)","en":"Breakfast at an alpine hut (AI demo image)","tr":"Dağ kulübesinde kahvaltı (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='fruehstueck-am-berg' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/hiking.webp',image_alt='{"de":"Geführte Wanderung auf einem Almenweg (KI-Demobild)","en":"Guided hike on an alpine meadow trail (AI demo image)","tr":"Alp yaylasında rehberli yürüyüş (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='gefuehrte-wanderung' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/bar.webp',image_alt='{"de":"Bar und Weinkeller mit offenem Kamin (KI-Demobild)","en":"Bar and wine cellar with an open fireplace (AI demo image)","tr":"Şömineli bar ve şarap mahzeni (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='wine-and-dine' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter-picnic.webp',image_alt='{"de":"Winterpicknick mit Schlitten und heißer Suppe (KI-Demobild)","en":"Winter picnic with a sled and hot soup (AI demo image)","tr":"Kızak ve sıcak çorbayla kış pikniği (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='experience' AND slug='winter-picknick' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/lake.webp',image_alt='{"de":"Klarer Bergsee mit Badesteg (KI-Demobild)","en":"Clear mountain lake with a bathing jetty (AI demo image)","tr":"İskeleli berrak dağ gölü (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='baden' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/cable-car.webp',image_alt='{"de":"Bergbahn über grünen Almwiesen (KI-Demobild)","en":"Cable car above green alpine meadows (AI demo image)","tr":"Yeşil Alp yaylalarının üzerinde teleferik (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='bergbahnen' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/family.webp',image_alt='{"de":"Heller Kinderclub mit Holzspielzeug (KI-Demobild)","en":"Bright kids club with wooden toys (AI demo image)","tr":"Ahşap oyuncaklı aydınlık çocuk kulübü (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='familie' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/golf.webp',image_alt='{"de":"Golfplatz zwischen See und Bergen (KI-Demobild)","en":"Golf course between lake and mountains (AI demo image)","tr":"Göl ve dağlar arasında golf sahası (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='golf' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter-trail.webp',image_alt='{"de":"Langlaufloipe und Winterweg im Wald (KI-Demobild)","en":"Cross-country ski trail and winter forest path (AI demo image)","tr":"Ormanda kayaklı koşu parkuru ve kış yolu (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='langlauf' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/bike.webp',image_alt='{"de":"Mountainbikes an einer Almhütte (KI-Demobild)","en":"Mountain bikes beside an alpine hut (AI demo image)","tr":"Dağ kulübesi yanında dağ bisikletleri (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='mountainbike' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter-picnic.webp',image_alt='{"de":"Winterpicknick mit Schlitten und heißer Suppe (KI-Demobild)","en":"Winter picnic with a sled and hot soup (AI demo image)","tr":"Kızak ve sıcak çorbayla kış pikniği (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='rodeln' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter.webp',image_alt='{"de":"Verschneite Skipiste mit Bergpanorama (KI-Demobild)","en":"Snow-covered ski slope with mountain panorama (AI demo image)","tr":"Dağ manzaralı karlı kayak pisti (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='skifahren' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/ski-touring.webp',image_alt='{"de":"Skitour im ersten Morgenlicht (KI-Demobild)","en":"Ski touring in the first morning light (AI demo image)","tr":"Günün ilk ışığında kayak turu (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='skitouren' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/hiking.webp',image_alt='{"de":"Geführte Wanderung auf einem Almenweg (KI-Demobild)","en":"Guided hike on an alpine meadow trail (AI demo image)","tr":"Alp yaylasında rehberli yürüyüş (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='wandern' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_stories SET image_url='https://app.fures.tech/images/alpin-panorama/winter-trail.webp',image_alt='{"de":"Langlaufloipe und Winterweg im Wald (KI-Demobild)","en":"Cross-country ski trail and winter forest path (AI demo image)","tr":"Ormanda kayaklı koşu parkuru ve kış yolu (yapay zekâ demo görseli)"}'::jsonb
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND kind='highlight' AND slug='winterwandern' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_offers SET image_url='https://app.fures.tech/images/alpin-panorama/exterior.webp'
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-fruehbucher' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_offers SET image_url='https://app.fures.tech/images/alpin-panorama/treatments.webp'
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='alpin-spa-paket' AND (image_url IS NULL OR btrim(image_url)='');

UPDATE public.website_offers SET image_url='https://app.fures.tech/images/alpin-panorama/family.webp'
WHERE hotel_id='9c1eb562-b1cb-4309-9537-2d81fe8026df' AND slug='familienzeit' AND (image_url IS NULL OR btrim(image_url)='');

COMMIT;
