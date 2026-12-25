-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('OPEN', 'CANCELLED', 'COMPLETED');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'CLOSED');

-- CreateEnum
CREATE TYPE "OfferEventType" AS ENUM ('CREATED', 'REVISED', 'COUNTERED', 'WITHDRAWN', 'REJECTED', 'ACCEPTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'PAID', 'FAILED', 'REFUNDED', 'DISPUTED', 'CASH_REPORTED');

-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL,
    "carrier_user_id" UUID,
    "company_id" UUID,
    "vehicle_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "origin_city_id" INTEGER NOT NULL,
    "destination_city_id" INTEGER NOT NULL,
    "departure_date" DATE NOT NULL,
    "flexible_days" SMALLINT NOT NULL DEFAULT 0,
    "departure_time_from" VARCHAR(5),
    "departure_time_to" VARCHAR(5),
    "capacity_kg" INTEGER NOT NULL,
    "reserved_kg" INTEGER NOT NULL DEFAULT 0,
    "accepted_categories" "CargoCategory"[],
    "is_return" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(500),
    "status" "TripStatus" NOT NULL DEFAULT 'OPEN',
    "cancelled_at" TIMESTAMPTZ(3),
    "cancel_reason" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offers" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "carrier_user_id" UUID,
    "company_id" UUID,
    "vehicle_id" UUID NOT NULL,
    "trip_id" UUID,
    "created_by_id" UUID NOT NULL,
    "price_centimes" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'MAD',
    "includes_loading" BOOLEAN NOT NULL DEFAULT false,
    "includes_unloading" BOOLEAN NOT NULL DEFAULT false,
    "includes_tolls" BOOLEAN NOT NULL DEFAULT false,
    "extra_services" VARCHAR(300),
    "notes" VARCHAR(500),
    "valid_until" TIMESTAMPTZ(3) NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'PENDING',
    "counter_price_centimes" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer_events" (
    "id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "type" "OfferEventType" NOT NULL,
    "actor_id" UUID,
    "price_centimes" INTEGER,
    "message" VARCHAR(500),
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offer_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "carrier_user_id" UUID,
    "company_id" UUID,
    "vehicle_id" UUID NOT NULL,
    "trip_id" UUID,
    "agreed_price_centimes" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'MAD',
    "reserved_kg" INTEGER NOT NULL DEFAULT 0,
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "trips_status_departure_date_idx" ON "trips"("status", "departure_date");

-- CreateIndex
CREATE INDEX "trips_origin_city_id_destination_city_id_idx" ON "trips"("origin_city_id", "destination_city_id");

-- CreateIndex
CREATE INDEX "trips_carrier_user_id_idx" ON "trips"("carrier_user_id");

-- CreateIndex
CREATE INDEX "trips_company_id_idx" ON "trips"("company_id");

-- CreateIndex
CREATE INDEX "offers_request_id_status_idx" ON "offers"("request_id", "status");

-- CreateIndex
CREATE INDEX "offers_carrier_user_id_created_at_idx" ON "offers"("carrier_user_id", "created_at");

-- CreateIndex
CREATE INDEX "offers_company_id_created_at_idx" ON "offers"("company_id", "created_at");

-- CreateIndex
CREATE INDEX "offer_events_offer_id_created_at_idx" ON "offer_events"("offer_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_request_id_key" ON "bookings"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_offer_id_key" ON "bookings"("offer_id");

-- CreateIndex
CREATE INDEX "bookings_customer_id_created_at_idx" ON "bookings"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "bookings_carrier_user_id_created_at_idx" ON "bookings"("carrier_user_id", "created_at");

-- CreateIndex
CREATE INDEX "bookings_company_id_created_at_idx" ON "bookings"("company_id", "created_at");

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_carrier_user_id_fkey" FOREIGN KEY ("carrier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_origin_city_id_fkey" FOREIGN KEY ("origin_city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_destination_city_id_fkey" FOREIGN KEY ("destination_city_id") REFERENCES "cities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_carrier_user_id_fkey" FOREIGN KEY ("carrier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_events" ADD CONSTRAINT "offer_events_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_carrier_user_id_fkey" FOREIGN KEY ("carrier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written integrity rules.
ALTER TABLE "trips" ADD CONSTRAINT "trips_single_owner_chk" CHECK (("carrier_user_id" IS NULL) <> ("company_id" IS NULL));
ALTER TABLE "trips" ADD CONSTRAINT "trips_capacity_chk" CHECK ("capacity_kg" > 0 AND "reserved_kg" >= 0 AND "reserved_kg" <= "capacity_kg");
ALTER TABLE "trips" ADD CONSTRAINT "trips_route_chk" CHECK ("origin_city_id" <> "destination_city_id");
ALTER TABLE "trips" ADD CONSTRAINT "trips_flexible_days_chk" CHECK ("flexible_days" BETWEEN 0 AND 7);
ALTER TABLE "trips" ADD CONSTRAINT "trips_cancel_chk" CHECK (("status" = 'CANCELLED') = ("cancelled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL));
ALTER TABLE "offers" ADD CONSTRAINT "offers_single_owner_chk" CHECK (("carrier_user_id" IS NULL) <> ("company_id" IS NULL));
ALTER TABLE "offers" ADD CONSTRAINT "offers_price_chk" CHECK ("price_centimes" > 0 AND ("counter_price_centimes" IS NULL OR "counter_price_centimes" > 0));
ALTER TABLE "offers" ADD CONSTRAINT "offers_currency_chk" CHECK ("currency" = 'MAD');
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_single_owner_chk" CHECK (("carrier_user_id" IS NULL) <> ("company_id" IS NULL));
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_price_chk" CHECK ("agreed_price_centimes" > 0 AND "reserved_kg" >= 0);
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_currency_chk" CHECK ("currency" = 'MAD');
-- At most one accepted offer per request (defence in depth next to bookings.request_id UNIQUE).
CREATE UNIQUE INDEX "offers_one_accepted_per_request" ON "offers" ("request_id") WHERE "status" = 'ACCEPTED';
