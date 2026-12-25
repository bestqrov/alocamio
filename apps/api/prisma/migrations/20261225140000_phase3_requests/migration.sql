-- PostGIS lives in its own schema so Prisma (which manages "public") never sees its tables.
CREATE SCHEMA IF NOT EXISTS gis;
CREATE EXTENSION IF NOT EXISTS postgis SCHEMA gis;

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'OFFERS_RECEIVED', 'NEGOTIATING', 'BOOKED', 'PICKUP_PENDING', 'IN_TRANSIT', 'DELIVERED_PENDING_CONFIRMATION', 'COMPLETED', 'CANCELLED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "CargoCategory" AS ENUM ('MOVING', 'FURNITURE', 'APPLIANCES', 'CONSTRUCTION_MATERIALS', 'FOOD_DRY', 'FRESH_PRODUCE', 'FROZEN', 'AGRICULTURAL', 'PARCELS', 'TEXTILES', 'MACHINERY', 'OTHER');

-- CreateEnum
CREATE TYPE "QuantityUnit" AS ENUM ('PIECE', 'BOX', 'PALLET', 'BAG', 'CRATE', 'OTHER');

-- CreateEnum
CREATE TYPE "LoadingResponsibility" AS ENUM ('CUSTOMER', 'CARRIER', 'SHARED');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('PHOTO', 'VIDEO', 'AUDIO');

-- CreateTable
CREATE TABLE "cities" (
    "id" SERIAL NOT NULL,
    "slug" VARCHAR(40) NOT NULL,
    "name_ar" VARCHAR(60) NOT NULL,
    "name_fr" VARCHAR(60) NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "cities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transport_requests" (
    "id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'DRAFT',
    "pickup_city_id" INTEGER,
    "pickup_address" VARCHAR(200),
    "pickup_lat" DOUBLE PRECISION,
    "pickup_lng" DOUBLE PRECISION,
    "dropoff_city_id" INTEGER,
    "dropoff_address" VARCHAR(200),
    "dropoff_lat" DOUBLE PRECISION,
    "dropoff_lng" DOUBLE PRECISION,
    "pickup_date" DATE,
    "pickup_time_from" VARCHAR(5),
    "pickup_time_to" VARCHAR(5),
    "flexible_days" SMALLINT NOT NULL DEFAULT 0,
    "preferred_vehicle_category" "VehicleCategory",
    "needs_loading" BOOLEAN NOT NULL DEFAULT false,
    "needs_unloading" BOOLEAN NOT NULL DEFAULT false,
    "loading_by" "LoadingResponsibility",
    "notes" VARCHAR(1000),
    "declares_restricted_goods" BOOLEAN NOT NULL DEFAULT false,
    "total_weight_kg" INTEGER NOT NULL DEFAULT 0,
    "distance_km" INTEGER,
    "published_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "transport_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cargo_items" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "position" SMALLINT NOT NULL,
    "category" "CargoCategory" NOT NULL,
    "description" VARCHAR(300) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "quantity_unit" "QuantityUnit" NOT NULL,
    "weight_kg" INTEGER NOT NULL,
    "weight_is_estimate" BOOLEAN NOT NULL DEFAULT true,
    "length_cm" INTEGER,
    "width_cm" INTEGER,
    "height_cm" INTEGER,
    "dimensions_are_estimate" BOOLEAN NOT NULL DEFAULT true,
    "fragile" BOOLEAN NOT NULL DEFAULT false,
    "special_handling" VARCHAR(300),
    "requires_refrigeration" BOOLEAN NOT NULL DEFAULT false,
    "min_temp_c" SMALLINT,
    "max_temp_c" SMALLINT,

    CONSTRAINT "cargo_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "request_id" UUID,
    "kind" "MediaKind" NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "thumb_key" VARCHAR(200),
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "duration_sec" SMALLINT,
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "request_status_events" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "from_status" "RequestStatus",
    "to_status" "RequestStatus" NOT NULL,
    "actor_id" UUID,
    "reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_status_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cities_slug_key" ON "cities"("slug");

-- CreateIndex
CREATE INDEX "transport_requests_customer_id_created_at_idx" ON "transport_requests"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "transport_requests_status_pickup_date_idx" ON "transport_requests"("status", "pickup_date");

-- CreateIndex
CREATE INDEX "transport_requests_pickup_city_id_idx" ON "transport_requests"("pickup_city_id");

-- CreateIndex
CREATE INDEX "transport_requests_dropoff_city_id_idx" ON "transport_requests"("dropoff_city_id");

-- CreateIndex
CREATE UNIQUE INDEX "cargo_items_request_id_position_key" ON "cargo_items"("request_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_storage_key_key" ON "media_assets"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_thumb_key_key" ON "media_assets"("thumb_key");

-- CreateIndex
CREATE INDEX "media_assets_request_id_idx" ON "media_assets"("request_id");

-- CreateIndex
CREATE INDEX "media_assets_owner_id_idx" ON "media_assets"("owner_id");

-- CreateIndex
CREATE INDEX "request_status_events_request_id_created_at_idx" ON "request_status_events"("request_id", "created_at");

-- AddForeignKey
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_pickup_city_id_fkey" FOREIGN KEY ("pickup_city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_dropoff_city_id_fkey" FOREIGN KEY ("dropoff_city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cargo_items" ADD CONSTRAINT "cargo_items_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "request_status_events" ADD CONSTRAINT "request_status_events_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written integrity rules (not expressible in Prisma).
ALTER TABLE "cities" ADD CONSTRAINT "cities_coords_chk" CHECK ("lat" BETWEEN 20.7 AND 36.0 AND "lng" BETWEEN -17.2 AND -0.9);
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_coords_pair_chk" CHECK (
  ("pickup_lat" IS NULL) = ("pickup_lng" IS NULL) AND ("dropoff_lat" IS NULL) = ("dropoff_lng" IS NULL));
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_flexible_days_chk" CHECK ("flexible_days" BETWEEN 0 AND 7);
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_weight_chk" CHECK ("total_weight_kg" >= 0);
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_published_chk" CHECK (
  "status" IN ('DRAFT') OR ("published_at" IS NOT NULL AND "pickup_city_id" IS NOT NULL AND "dropoff_city_id" IS NOT NULL AND "pickup_date" IS NOT NULL AND "total_weight_kg" > 0)
  OR ("status" = 'CANCELLED'));
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_cancel_chk" CHECK (
  ("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL));
ALTER TABLE "transport_requests" ADD CONSTRAINT "transport_requests_restricted_chk" CHECK (
  "declares_restricted_goods" = false OR "status" IN ('DRAFT', 'CANCELLED'));
ALTER TABLE "cargo_items" ADD CONSTRAINT "cargo_items_values_chk" CHECK (
  "quantity" > 0 AND "weight_kg" > 0 AND "position" >= 0
  AND ("length_cm" IS NULL OR "length_cm" > 0) AND ("width_cm" IS NULL OR "width_cm" > 0) AND ("height_cm" IS NULL OR "height_cm" > 0));
ALTER TABLE "cargo_items" ADD CONSTRAINT "cargo_items_temperature_chk" CHECK (
  ("requires_refrigeration" OR ("min_temp_c" IS NULL AND "max_temp_c" IS NULL))
  AND ("min_temp_c" IS NULL OR "max_temp_c" IS NULL OR "min_temp_c" <= "max_temp_c"));
ALTER TABLE "media_assets" ADD CONSTRAINT "media_assets_size_chk" CHECK ("size_bytes" > 0 AND ("duration_sec" IS NULL OR "duration_sec" >= 0));

-- Reference cities (city-centre coordinates, approximate).
INSERT INTO "cities" ("slug", "name_ar", "name_fr", "lat", "lng") VALUES
  ('casablanca', 'الدار البيضاء', 'Casablanca', 33.5731, -7.5898),
  ('rabat', 'الرباط', 'Rabat', 34.0209, -6.8416),
  ('sale', 'سلا', 'Salé', 34.0531, -6.7985),
  ('temara', 'تمارة', 'Témara', 33.9287, -6.9063),
  ('kenitra', 'القنيطرة', 'Kénitra', 34.2610, -6.5802),
  ('mohammedia', 'المحمدية', 'Mohammedia', 33.6866, -7.3830),
  ('el-jadida', 'الجديدة', 'El Jadida', 33.2316, -8.5007),
  ('settat', 'سطات', 'Settat', 33.0010, -7.6166),
  ('berrechid', 'برشيد', 'Berrechid', 33.2655, -7.5875),
  ('khouribga', 'خريبكة', 'Khouribga', 32.8811, -6.9063),
  ('beni-mellal', 'بني ملال', 'Béni Mellal', 32.3373, -6.3498),
  ('marrakech', 'مراكش', 'Marrakech', 31.6295, -7.9811),
  ('safi', 'آسفي', 'Safi', 32.2994, -9.2372),
  ('essaouira', 'الصويرة', 'Essaouira', 31.5085, -9.7595),
  ('agadir', 'أكادير', 'Agadir', 30.4278, -9.5981),
  ('inezgane', 'إنزكان', 'Inezgane', 30.3553, -9.5366),
  ('taroudant', 'تارودانت', 'Taroudant', 30.4703, -8.8770),
  ('tiznit', 'تيزنيت', 'Tiznit', 29.6974, -9.7316),
  ('guelmim', 'كلميم', 'Guelmim', 28.9870, -10.0574),
  ('laayoune', 'العيون', 'Laâyoune', 27.1253, -13.1625),
  ('dakhla', 'الداخلة', 'Dakhla', 23.6848, -15.9580),
  ('ouarzazate', 'ورزازات', 'Ouarzazate', 30.9189, -6.8934),
  ('errachidia', 'الرشيدية', 'Errachidia', 31.9314, -4.4247),
  ('fes', 'فاس', 'Fès', 34.0331, -5.0003),
  ('meknes', 'مكناس', 'Meknès', 33.8935, -5.5473),
  ('ifrane', 'إفران', 'Ifrane', 33.5228, -5.1100),
  ('taza', 'تازة', 'Taza', 34.2100, -4.0100),
  ('tanger', 'طنجة', 'Tanger', 35.7595, -5.8340),
  ('tetouan', 'تطوان', 'Tétouan', 35.5889, -5.3626),
  ('larache', 'العرائش', 'Larache', 35.1932, -6.1557),
  ('al-hoceima', 'الحسيمة', 'Al Hoceïma', 35.2517, -3.9372),
  ('nador', 'الناظور', 'Nador', 35.1681, -2.9335),
  ('oujda', 'وجدة', 'Oujda', 34.6814, -1.9086),
  ('berkane', 'بركان', 'Berkane', 34.9200, -2.3200);
