-- A trip that has left is no longer offered to customers. (The new value is not used in this file.)
ALTER TYPE "TripStatus" ADD VALUE 'DEPARTED' AFTER 'OPEN';
CREATE TYPE "AvailabilityStatus" AS ENUM ('ACTIVE', 'ENDED');

-- Trips: how far the carrier accepts to leave the road (null = platform default), cargo along the way, linked way back.
ALTER TABLE "trips"
  ADD COLUMN "max_detour_km" SMALLINT,
  ADD COLUMN "accepts_along_route" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "return_of_id" UUID;
ALTER TABLE "trips" ADD CONSTRAINT "trips_max_detour_chk" CHECK ("max_detour_km" IS NULL OR "max_detour_km" BETWEEN 1 AND 100);
CREATE UNIQUE INDEX "trips_return_of_id_key" ON "trips"("return_of_id");
ALTER TABLE "trips" ADD CONSTRAINT "trips_return_of_id_fkey" FOREIGN KEY ("return_of_id") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A vehicle free to load now, with or without a destination.
CREATE TABLE "vehicle_availabilities" (
    "id" UUID NOT NULL,
    "carrier_user_id" UUID,
    "company_id" UUID,
    "vehicle_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "city_id" INTEGER NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "destination_city_id" INTEGER,
    "via_city_ids" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    "max_detour_km" SMALLINT NOT NULL DEFAULT 30,
    "capacity_kg" INTEGER NOT NULL,
    "reserved_kg" INTEGER NOT NULL DEFAULT 0,
    "accepted_categories" "CargoCategory"[],
    "available_from" TIMESTAMPTZ(3) NOT NULL,
    "available_until" TIMESTAMPTZ(3) NOT NULL,
    "notes" VARCHAR(500),
    "status" "AvailabilityStatus" NOT NULL DEFAULT 'ACTIVE',
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicle_availabilities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "vehicle_availabilities_status_available_until_idx" ON "vehicle_availabilities"("status", "available_until");
CREATE INDEX "vehicle_availabilities_carrier_user_id_idx" ON "vehicle_availabilities"("carrier_user_id");
CREATE INDEX "vehicle_availabilities_company_id_idx" ON "vehicle_availabilities"("company_id");
CREATE INDEX "vehicle_availabilities_vehicle_id_idx" ON "vehicle_availabilities"("vehicle_id");
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_carrier_user_id_fkey" FOREIGN KEY ("carrier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_city_id_fkey" FOREIGN KEY ("city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_destination_city_id_fkey" FOREIGN KEY ("destination_city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_single_owner_chk" CHECK (("carrier_user_id" IS NULL) <> ("company_id" IS NULL));
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_capacity_chk" CHECK ("capacity_kg" > 0 AND "reserved_kg" >= 0 AND "reserved_kg" <= "capacity_kg");
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_period_chk" CHECK ("available_until" > "available_from");
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_detour_chk" CHECK ("max_detour_km" BETWEEN 1 AND 100);
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_coords_chk" CHECK (("lat" IS NULL) = ("lng" IS NULL));
ALTER TABLE "vehicle_availabilities" ADD CONSTRAINT "vehicle_availabilities_ended_chk" CHECK (("status" = 'ENDED') = ("ended_at" IS NOT NULL));
-- One live availability per vehicle, even with two taps at the same moment.
CREATE UNIQUE INDEX "vehicle_availabilities_one_active_key" ON "vehicle_availabilities"("vehicle_id") WHERE "status" = 'ACTIVE';

ALTER TABLE "offers" ADD COLUMN "availability_id" UUID;
ALTER TABLE "offers" ADD CONSTRAINT "offers_availability_id_fkey" FOREIGN KEY ("availability_id") REFERENCES "vehicle_availabilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "offers" ADD CONSTRAINT "offers_one_source_chk" CHECK ("trip_id" IS NULL OR "availability_id" IS NULL);

-- Bookings: the part of the trip's route the cargo is on board (0 = origin, 1 = destination). Null on older ones = all of it.
ALTER TABLE "bookings"
  ADD COLUMN "availability_id" UUID,
  ADD COLUMN "route_from" DOUBLE PRECISION,
  ADD COLUMN "route_to" DOUBLE PRECISION;
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_availability_id_fkey" FOREIGN KEY ("availability_id") REFERENCES "vehicle_availabilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Carriers are told once about each request. Requests already published are marked as done: nobody is flooded at deployment.
ALTER TABLE "transport_requests" ADD COLUMN "match_notified_at" TIMESTAMPTZ(3);
UPDATE "transport_requests" SET "match_notified_at" = now() WHERE "published_at" IS NOT NULL;
CREATE INDEX "transport_requests_match_pending_idx" ON "transport_requests"("published_at") WHERE "match_notified_at" IS NULL AND "published_at" IS NOT NULL;

-- Phone notifications (Web Push). Existing notifications are never pushed.
ALTER TABLE "notifications" ADD COLUMN "pushed_at" TIMESTAMPTZ(3);
UPDATE "notifications" SET "pushed_at" = "created_at";
CREATE INDEX "notifications_push_pending_idx" ON "notifications"("created_at") WHERE "pushed_at" IS NULL;
CREATE TABLE "push_subscriptions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "endpoint" VARCHAR(1000) NOT NULL,
    "p256dh" VARCHAR(200) NOT NULL,
    "auth" VARCHAR(100) NOT NULL,
    "locale" "Locale" NOT NULL DEFAULT 'ar',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
