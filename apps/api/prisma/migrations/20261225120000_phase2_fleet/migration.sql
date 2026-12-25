-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('TRIPORTEUR', 'SMALL_UTILITY', 'PICKUP', 'CAMIONNETTE', 'FOURGON', 'TRUCK', 'SPECIALIZED_TRUCK', 'REFRIGERATED_TRUCK');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "VehicleDocumentType" AS ENUM ('CARTE_GRISE', 'INSURANCE', 'TECHNICAL_INSPECTION', 'TRANSPORT_AUTHORIZATION', 'OTHER');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CompanyMemberRole" AS ENUM ('OWNER', 'MANAGER', 'DRIVER');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'DECLINED', 'REMOVED');

-- CreateTable
CREATE TABLE "carrier_profiles" (
    "user_id" UUID NOT NULL,
    "display_name" VARCHAR(80),
    "base_city" VARCHAR(80) NOT NULL,
    "bio" VARCHAR(500),
    "whatsapp_phone" VARCHAR(20),
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" VARCHAR(500),
    "verified_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "carrier_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "legal_name" VARCHAR(120) NOT NULL,
    "trade_name" VARCHAR(120),
    "ice" CHAR(15),
    "city" VARCHAR(80) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" VARCHAR(500),
    "verified_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_members" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "CompanyMemberRole" NOT NULL,
    "status" "MembershipStatus" NOT NULL,
    "invited_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "company_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID,
    "company_id" UUID,
    "assigned_driver_id" UUID,
    "category" "VehicleCategory" NOT NULL,
    "plate_number" VARCHAR(16) NOT NULL,
    "make" VARCHAR(40),
    "model" VARCHAR(40),
    "year" SMALLINT,
    "max_weight_kg" INTEGER NOT NULL,
    "cargo_length_cm" INTEGER,
    "cargo_width_cm" INTEGER,
    "cargo_height_cm" INTEGER,
    "refrigerated" BOOLEAN NOT NULL DEFAULT false,
    "min_temp_c" SMALLINT,
    "max_temp_c" SMALLINT,
    "status" "VehicleStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "rejection_reason" VARCHAR(500),
    "verified_at" TIMESTAMPTZ(3),
    "verified_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_documents" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "type" "VehicleDocumentType" NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "expires_on" DATE,
    "status" "DocumentStatus" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" VARCHAR(500),
    "reviewed_at" TIMESTAMPTZ(3),
    "reviewed_by_id" UUID,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "carrier_profiles_status_idx" ON "carrier_profiles"("status");

-- CreateIndex
CREATE UNIQUE INDEX "companies_ice_key" ON "companies"("ice");

-- CreateIndex
CREATE INDEX "companies_status_idx" ON "companies"("status");

-- CreateIndex
CREATE INDEX "companies_created_at_idx" ON "companies"("created_at");

-- CreateIndex
CREATE INDEX "company_members_user_id_status_idx" ON "company_members"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "company_members_company_id_user_id_key" ON "company_members"("company_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_plate_number_key" ON "vehicles"("plate_number");

-- CreateIndex
CREATE INDEX "vehicles_owner_user_id_idx" ON "vehicles"("owner_user_id");

-- CreateIndex
CREATE INDEX "vehicles_company_id_idx" ON "vehicles"("company_id");

-- CreateIndex
CREATE INDEX "vehicles_status_idx" ON "vehicles"("status");

-- CreateIndex
CREATE INDEX "vehicles_category_idx" ON "vehicles"("category");

-- CreateIndex
CREATE INDEX "vehicles_created_at_idx" ON "vehicles"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_documents_storage_key_key" ON "vehicle_documents"("storage_key");

-- CreateIndex
CREATE INDEX "vehicle_documents_vehicle_id_idx" ON "vehicle_documents"("vehicle_id");

-- CreateIndex
CREATE INDEX "vehicle_documents_status_idx" ON "vehicle_documents"("status");

-- CreateIndex
CREATE INDEX "vehicle_documents_created_at_idx" ON "vehicle_documents"("created_at");

-- AddForeignKey
ALTER TABLE "carrier_profiles" ADD CONSTRAINT "carrier_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_members" ADD CONSTRAINT "company_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_assigned_driver_id_fkey" FOREIGN KEY ("assigned_driver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Business rules enforced by the database, not only by the API.
-- A vehicle belongs to exactly one carrier or one company.
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_single_owner_chk"
  CHECK (("owner_user_id" IS NOT NULL) <> ("company_id" IS NOT NULL));
-- Capacity and dimensions are positive.
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_capacity_chk"
  CHECK ("max_weight_kg" > 0
     AND ("cargo_length_cm" IS NULL OR "cargo_length_cm" > 0)
     AND ("cargo_width_cm" IS NULL OR "cargo_width_cm" > 0)
     AND ("cargo_height_cm" IS NULL OR "cargo_height_cm" > 0));
-- Temperatures only on refrigerated vehicles, with min <= max.
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_temperature_chk"
  CHECK (("refrigerated" OR ("min_temp_c" IS NULL AND "max_temp_c" IS NULL))
     AND ("min_temp_c" IS NULL OR "max_temp_c" IS NULL OR "min_temp_c" <= "max_temp_c"));
ALTER TABLE "vehicle_documents" ADD CONSTRAINT "vehicle_documents_size_chk" CHECK ("size_bytes" > 0);
