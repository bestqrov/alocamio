-- Vehicles: gross weight, body and trailer. All optional, so registered vehicles stay valid.
ALTER TABLE "vehicles"
  ADD COLUMN "gross_weight_kg" INTEGER,
  ADD COLUMN "body_type" "VehicleBodyType",
  ADD COLUMN "trailer_plate" VARCHAR(20);
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_gross_weight_chk" CHECK ("gross_weight_kg" IS NULL OR "gross_weight_kg" > "max_weight_kg");

-- Cities: a zone groups a city with its surroundings; transport inside one zone is local, not intercity.
ALTER TABLE "cities" ADD COLUMN "zone" VARCHAR(40);
INSERT INTO "cities" ("slug", "name_ar", "name_fr", "lat", "lng") VALUES
  ('ait-melloul', 'أيت ملول', 'Aït Melloul', 30.3342, -9.4972),
  ('dcheira', 'الدشيرة', 'Dcheira', 30.3744, -9.5355)
ON CONFLICT ("slug") DO NOTHING;
UPDATE "cities" SET "zone" = CASE
  WHEN "slug" IN ('agadir', 'inezgane', 'ait-melloul', 'dcheira') THEN 'agadir'
  WHEN "slug" IN ('casablanca', 'mohammedia') THEN 'casablanca'
  ELSE "slug" END;
ALTER TABLE "cities" ALTER COLUMN "zone" SET NOT NULL;
CREATE INDEX "cities_zone_idx" ON "cities"("zone");

-- Requests: the service, derived from the route and the chosen vehicle, kept apart from the kind of cargo.
ALTER TABLE "transport_requests" ADD COLUMN "service_type" "ServiceType";
UPDATE "transport_requests" r
SET "service_type" = CASE WHEN p."zone" = d."zone" THEN 'LOCAL_TRANSPORT'::"ServiceType" ELSE 'INTERCITY'::"ServiceType" END
FROM "cities" p, "cities" d
WHERE p."id" = r."pickup_city_id" AND d."id" = r."dropoff_city_id";
CREATE INDEX "transport_requests_service_type_idx" ON "transport_requests"("service_type");

-- Trips: the cities the truck passes through, in order, between origin and destination.
CREATE TABLE "trip_stops" (
    "trip_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "city_id" INTEGER NOT NULL,

    CONSTRAINT "trip_stops_pkey" PRIMARY KEY ("trip_id", "position")
);
CREATE UNIQUE INDEX "trip_stops_trip_id_city_id_key" ON "trip_stops"("trip_id", "city_id");
CREATE INDEX "trip_stops_city_id_idx" ON "trip_stops"("city_id");
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trip_stops" ADD CONSTRAINT "trip_stops_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Which service is open where (by pickup zone). A missing row means closed.
CREATE TABLE "service_areas" (
    "zone" VARCHAR(40) NOT NULL,
    "service" "ServiceType" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_areas_pkey" PRIMARY KEY ("zone", "service")
);
-- Transport already worked everywhere: it stays open. Motorcycle delivery is new: launch cities only.
INSERT INTO "service_areas" ("zone", "service", "enabled")
SELECT z."zone", s."service", s."service" <> 'MOTO_DELIVERY' OR z."zone" IN ('agadir', 'casablanca', 'marrakech', 'tanger')
FROM (SELECT DISTINCT "zone" FROM "cities") z
CROSS JOIN (SELECT unnest(enum_range(NULL::"ServiceType")) AS "service") s;
