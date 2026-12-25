-- CreateEnum
CREATE TYPE "AccountDocumentType" AS ENUM ('DRIVING_LICENSE', 'PROFESSIONAL_CARD', 'COMMERCIAL_REGISTER', 'ICE_CERTIFICATE', 'TRANSPORT_LICENSE', 'OTHER');

-- CreateTable
CREATE TABLE "account_documents" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "company_id" UUID,
    "type" "AccountDocumentType" NOT NULL,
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

    CONSTRAINT "account_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_documents_storage_key_key" ON "account_documents"("storage_key");

-- CreateIndex
CREATE INDEX "account_documents_user_id_idx" ON "account_documents"("user_id");

-- CreateIndex
CREATE INDEX "account_documents_company_id_idx" ON "account_documents"("company_id");

-- CreateIndex
CREATE INDEX "account_documents_status_idx" ON "account_documents"("status");

-- AddForeignKey
ALTER TABLE "account_documents" ADD CONSTRAINT "account_documents_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "account_documents" ADD CONSTRAINT "account_documents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactly one owner: a carrier (user) or a company.
ALTER TABLE "account_documents" ADD CONSTRAINT "account_documents_single_owner_chk"
  CHECK (("user_id" IS NOT NULL) <> ("company_id" IS NOT NULL));
ALTER TABLE "account_documents" ADD CONSTRAINT "account_documents_size_chk" CHECK ("size_bytes" > 0);
