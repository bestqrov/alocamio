-- Local delivery: two kinds of cargo, the other towns, and the areas where a carrier works.

-- Not used below: a new enum value cannot be used in the transaction that adds it.
ALTER TYPE "CargoCategory" ADD VALUE 'DOCUMENTS';
ALTER TYPE "CargoCategory" ADD VALUE 'SHOPPING';

-- Suburbs join the zone of their city: moving between them is local. Coordinates: Wikidata and Wikipedia.
INSERT INTO "cities" ("slug", "name_ar", "name_fr", "lat", "lng", "zone") VALUES
  ('drarga', 'الدراركة', 'Drarga', 30.3800, -9.4790, 'agadir'),
  ('aourir', 'أورير', 'Aourir', 30.4924, -9.6355, 'agadir'),
  ('temsia', 'التمسية', 'Temsia', 30.3633, -9.4144, 'agadir'),
  ('bouskoura', 'بوسكورة', 'Bouskoura', 33.4489, -7.6486, 'casablanca'),
  ('dar-bouazza', 'دار بوعزة', 'Dar Bouazza', 33.5217, -7.8164, 'casablanca'),
  ('nouaceur', 'النواصر', 'Nouaceur', 33.3611, -7.6114, 'casablanca'),
  ('mediouna', 'مديونة', 'Médiouna', 33.4556, -7.5208, 'casablanca'),
  ('tit-mellil', 'تيط مليل', 'Tit Mellil', 33.5533, -7.4822, 'casablanca'),
  ('ain-harrouda', 'عين حرودة', 'Aïn Harrouda', 33.6372, -7.4483, 'casablanca'),
  ('tamansourt', 'تامنصورت', 'Tamansourt', 31.7556, -8.1114, 'marrakech'),
  ('gueznaia', 'كزناية', 'Gueznaia', 35.7034, -5.8873, 'tanger'),
  ('martil', 'مرتيل', 'Martil', 35.6174, -5.2742, 'tetouan'),
  ('mdiq', 'المضيق', 'M''diq', 35.6834, -5.3232, 'tetouan'),
  ('skhirat', 'الصخيرات', 'Skhirat', 33.8536, -7.0356, 'temara'),
  ('ouislane', 'ويسلان', 'Ouislane', 33.9130, -5.4887, 'meknes'),
  ('biougra', 'بيوكرة', 'Biougra', 30.2144, -9.3708, 'biougra'),
  ('oulad-teima', 'أولاد تايمة', 'Oulad Teima', 30.4000, -9.2100, 'oulad-teima'),
  ('belfaa', 'بلفاع', 'Belfaa', 30.0314, -9.5542, 'belfaa'),
  ('oulad-berhil', 'أولاد برحيل', 'Oulad Berhil', 30.6500, -8.4800, 'oulad-berhil'),
  ('taliouine', 'تالوين', 'Taliouine', 30.5300, -7.9247, 'taliouine'),
  ('tata', 'طاطا', 'Tata', 29.7428, -7.9725, 'tata'),
  ('sidi-ifni', 'سيدي إفني', 'Sidi Ifni', 29.3798, -10.1730, 'sidi-ifni'),
  ('tan-tan', 'طانطان', 'Tan-Tan', 28.4333, -11.1000, 'tan-tan'),
  ('es-semara', 'السمارة', 'Es-Semara', 26.7394, -11.6703, 'es-semara'),
  ('boujdour', 'بوجدور', 'Boujdour', 26.1333, -14.4667, 'boujdour'),
  ('had-soualem', 'السوالم', 'Had Soualem', 33.4178, -7.8472, 'had-soualem'),
  ('benslimane', 'بنسليمان', 'Benslimane', 33.6122, -7.1211, 'benslimane'),
  ('bouznika', 'بوزنيقة', 'Bouznika', 33.7894, -7.1597, 'bouznika'),
  ('azemmour', 'أزمور', 'Azemmour', 33.2833, -8.3333, 'azemmour'),
  ('sidi-bennour', 'سيدي بنور', 'Sidi Bennour', 32.6550, -8.4292, 'sidi-bennour'),
  ('youssoufia', 'اليوسفية', 'Youssoufia', 32.2500, -8.5300, 'youssoufia'),
  ('tahannaout', 'تحناوت', 'Tahannaout', 31.3514, -7.9508, 'tahannaout'),
  ('ait-ourir', 'آيت أورير', 'Aït Ourir', 31.5644, -7.6628, 'ait-ourir'),
  ('chichaoua', 'شيشاوة', 'Chichaoua', 31.5440, -8.7660, 'chichaoua'),
  ('imintanoute', 'إمنتانوت', 'Imintanoute', 31.1600, -8.8500, 'imintanoute'),
  ('ben-guerir', 'ابن جرير', 'Ben Guerir', 32.2300, -7.9500, 'ben-guerir'),
  ('el-kelaa-des-sraghna', 'قلعة السراغنة', 'El Kelaa des Sraghna', 32.0500, -7.4000, 'el-kelaa-des-sraghna'),
  ('demnate', 'دمنات', 'Demnate', 31.7311, -7.0361, 'demnate'),
  ('azilal', 'أزيلال', 'Azilal', 31.9600, -6.5600, 'azilal'),
  ('fquih-ben-salah', 'الفقيه بن صالح', 'Fquih Ben Salah', 32.5050, -6.6886, 'fquih-ben-salah'),
  ('souk-sebt', 'سوق السبت أولاد النمة', 'Souk Sebt Oulad Nemma', 32.3000, -6.7000, 'souk-sebt'),
  ('kasba-tadla', 'قصبة تادلة', 'Kasba Tadla', 32.6000, -6.2600, 'kasba-tadla'),
  ('oued-zem', 'وادي زم', 'Oued Zem', 32.8619, -6.5711, 'oued-zem'),
  ('khenifra', 'خنيفرة', 'Khénifra', 32.9300, -5.6600, 'khenifra'),
  ('midelt', 'ميدلت', 'Midelt', 32.6800, -4.7400, 'midelt'),
  ('azrou', 'أزرو', 'Azrou', 33.4362, -5.2218, 'azrou'),
  ('el-hajeb', 'الحاجب', 'El Hajeb', 33.6928, -5.3711, 'el-hajeb'),
  ('sefrou', 'صفرو', 'Sefrou', 33.8300, -4.8300, 'sefrou'),
  ('missour', 'ميسور', 'Missour', 33.0500, -3.9908, 'missour'),
  ('taounate', 'تاونات', 'Taounate', 34.5358, -4.6400, 'taounate'),
  ('khemisset', 'الخميسات', 'Khémisset', 33.8100, -6.0600, 'khemisset'),
  ('tiflet', 'تيفلت', 'Tiflet', 33.9000, -6.3300, 'tiflet'),
  ('sidi-slimane', 'سيدي سليمان', 'Sidi Slimane', 34.2600, -5.9300, 'sidi-slimane'),
  ('sidi-yahya-el-gharb', 'سيدي يحيى الغرب', 'Sidi Yahya El Gharb', 34.3092, -6.3114, 'sidi-yahya-el-gharb'),
  ('sidi-kacem', 'سيدي قاسم', 'Sidi Kacem', 34.2267, -5.7167, 'sidi-kacem'),
  ('souk-el-arbaa', 'سوق الأربعاء الغرب', 'Souk El Arbaa du Gharb', 34.6830, -5.9830, 'souk-el-arbaa'),
  ('ouazzane', 'وزان', 'Ouazzane', 34.7979, -5.5819, 'ouazzane'),
  ('ksar-el-kebir', 'القصر الكبير', 'Ksar El Kebir', 34.9991, -5.8998, 'ksar-el-kebir'),
  ('asilah', 'أصيلة', 'Asilah', 35.4618, -6.0377, 'asilah'),
  ('chefchaouen', 'شفشاون', 'Chefchaouen', 35.1688, -5.2683, 'chefchaouen'),
  ('fnideq', 'الفنيدق', 'Fnideq', 35.8392, -5.3614, 'fnideq'),
  ('imzouren', 'إمزورن', 'Imzouren', 35.1500, -3.8670, 'imzouren'),
  ('driouch', 'الدريوش', 'Driouch', 34.9769, -3.3910, 'driouch'),
  ('selouane', 'سلوان', 'Selouane', 35.0708, -2.9392, 'selouane'),
  ('zaio', 'زايو', 'Zaio', 34.9419, -2.7342, 'zaio'),
  ('ahfir', 'أحفير', 'Ahfir', 34.9514, -2.1025, 'ahfir'),
  ('taourirt', 'تاوريرت', 'Taourirt', 34.4100, -2.8900, 'taourirt'),
  ('guercif', 'جرسيف', 'Guercif', 34.2300, -3.3600, 'guercif'),
  ('jerada', 'جرادة', 'Jerada', 34.3100, -2.1600, 'jerada'),
  ('tinghir', 'تنغير', 'Tinghir', 31.5147, -5.5328, 'tinghir'),
  ('kelaat-mgouna', 'قلعة مكونة', 'Kelaat M''Gouna', 31.2411, -6.1275, 'kelaat-mgouna'),
  ('erfoud', 'أرفود', 'Erfoud', 31.4388, -4.2437, 'erfoud'),
  ('zagora', 'زاكورة', 'Zagora', 30.3316, -5.8376, 'zagora')
ON CONFLICT ("slug") DO NOTHING;

-- Same rule as for the first cities: transport is open everywhere, motorcycle delivery only where an admin opened it.
INSERT INTO "service_areas" ("zone", "service", "enabled")
SELECT z."zone", s."service", s."service" <> 'MOTO_DELIVERY'
FROM (SELECT DISTINCT "zone" FROM "cities") z
CROSS JOIN (SELECT unnest(enum_range(NULL::"ServiceType")) AS "service") s
ON CONFLICT ("zone", "service") DO NOTHING;

CREATE TABLE "work_areas" (
    "id" UUID NOT NULL,
    "carrier_user_id" UUID,
    "company_id" UUID,
    "city_id" INTEGER NOT NULL,
    "radius_km" SMALLINT NOT NULL,
    "intercity" BOOLEAN NOT NULL DEFAULT false,
    "alerts" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "work_areas_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "work_areas_one_party" CHECK (num_nonnulls("carrier_user_id", "company_id") = 1),
    CONSTRAINT "work_areas_radius" CHECK ("radius_km" BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX "work_areas_carrier_user_id_city_id_key" ON "work_areas"("carrier_user_id", "city_id");
CREATE UNIQUE INDEX "work_areas_company_id_city_id_key" ON "work_areas"("company_id", "city_id");
CREATE INDEX "work_areas_city_id_idx" ON "work_areas"("city_id");
ALTER TABLE "work_areas" ADD CONSTRAINT "work_areas_carrier_user_id_fkey" FOREIGN KEY ("carrier_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_areas" ADD CONSTRAINT "work_areas_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "work_areas" ADD CONSTRAINT "work_areas_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
