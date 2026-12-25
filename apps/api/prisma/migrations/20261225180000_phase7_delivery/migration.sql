-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "DisputeReason" AS ENUM ('DAMAGED', 'MISSING_ITEMS', 'NOT_DELIVERED', 'LATE', 'NO_SHOW', 'PRICE_CHANGE', 'PAYMENT', 'BEHAVIOUR', 'OTHER');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateEnum
CREATE TYPE "BookingSide" AS ENUM ('CUSTOMER', 'CARRIER');

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "cancel_reason" VARCHAR(500),
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "cancelled_by_id" UUID,
ADD COLUMN     "completed_at" TIMESTAMPTZ(3),
ADD COLUMN     "delivered_at" TIMESTAMPTZ(3),
ADD COLUMN     "delivery_note" VARCHAR(500),
ADD COLUMN     "payment_method" "PaymentMethod",
ADD COLUMN     "payment_reported_at" TIMESTAMPTZ(3),
ADD COLUMN     "payment_reported_by_id" UUID,
ADD COLUMN     "picked_up_at" TIMESTAMPTZ(3),
ADD COLUMN     "pickup_started_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "disputes" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "opened_by_id" UUID NOT NULL,
    "opened_by_side" "BookingSide" NOT NULL,
    "reason" "DisputeReason" NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "previous_status" "RequestStatus" NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "outcome" "RequestStatus",
    "resolution_note" VARCHAR(2000),
    "resolved_by_id" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "disputes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispute_attachments" (
    "id" UUID NOT NULL,
    "dispute_id" UUID NOT NULL,
    "uploader_id" UUID NOT NULL,
    "storage_key" VARCHAR(80) NOT NULL,
    "mime_type" VARCHAR(40) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispute_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "author_side" "BookingSide" NOT NULL,
    "target_user_id" UUID,
    "target_company_id" UUID,
    "rating" SMALLINT NOT NULL,
    "comment" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "data" JSONB NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "disputes_status_created_at_idx" ON "disputes"("status", "created_at");

-- CreateIndex
CREATE INDEX "disputes_booking_id_idx" ON "disputes"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "dispute_attachments_storage_key_key" ON "dispute_attachments"("storage_key");

-- CreateIndex
CREATE INDEX "dispute_attachments_dispute_id_idx" ON "dispute_attachments"("dispute_id");

-- CreateIndex
CREATE INDEX "reviews_target_user_id_idx" ON "reviews"("target_user_id");

-- CreateIndex
CREATE INDEX "reviews_target_company_id_idx" ON "reviews"("target_company_id");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_author_side_key" ON "reviews"("booking_id", "author_side");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_opened_by_id_fkey" FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispute_attachments" ADD CONSTRAINT "dispute_attachments_dispute_id_fkey" FOREIGN KEY ("dispute_id") REFERENCES "disputes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispute_attachments" ADD CONSTRAINT "dispute_attachments_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_target_user_id_fkey" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_target_company_id_fkey" FOREIGN KEY ("target_company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written constraints -------------------------------------------------

-- At most one open dispute per booking.
CREATE UNIQUE INDEX "disputes_one_open_per_booking" ON "disputes"("booking_id") WHERE "status" = 'OPEN';
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_resolution_chk" CHECK (
  ("status" = 'OPEN' AND "outcome" IS NULL AND "resolved_at" IS NULL AND "resolved_by_id" IS NULL)
  OR ("status" = 'RESOLVED' AND "outcome" IN ('COMPLETED', 'CANCELLED') AND "resolved_at" IS NOT NULL AND "resolved_by_id" IS NOT NULL AND "resolution_note" IS NOT NULL)
);
ALTER TABLE "dispute_attachments" ADD CONSTRAINT "dispute_attachments_size_chk" CHECK ("size_bytes" > 0 AND "size_bytes" <= 10485760);

-- A review targets exactly one subject; the rating is 1..5.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_target_chk" CHECK (("target_user_id" IS NULL) <> ("target_company_id" IS NULL));
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_chk" CHECK ("rating" BETWEEN 1 AND 5);

-- Booking lifecycle timestamps go together with their fields.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_cancel_chk" CHECK (("cancelled_at" IS NULL) = ("cancel_reason" IS NULL));
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_payment_report_chk" CHECK (("payment_method" IS NULL) = ("payment_reported_at" IS NULL));
