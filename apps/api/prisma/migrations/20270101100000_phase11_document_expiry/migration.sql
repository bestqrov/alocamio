-- Reminders before a document ends. Additive only: nothing is blocked and no existing row changes meaning.
-- 0 = nothing sent yet, 1 = told it ends soon, 2 = told it has ended.
ALTER TABLE "vehicle_documents" ADD COLUMN "expiry_notice" SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE "account_documents" ADD COLUMN "expiry_notice" SMALLINT NOT NULL DEFAULT 0;

CREATE INDEX "vehicle_documents_expiry_pending_idx" ON "vehicle_documents"("expires_on") WHERE "expiry_notice" < 2 AND "expires_on" IS NOT NULL;
CREATE INDEX "account_documents_expiry_pending_idx" ON "account_documents"("expires_on") WHERE "expiry_notice" < 2 AND "expires_on" IS NOT NULL;
