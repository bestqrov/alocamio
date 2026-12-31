-- Conversation between a customer and one carrier (the offer is the conversation), reports, and password recovery.
-- Additive only.

-- CreateEnum
CREATE TYPE "MessageReportReason" AS ENUM ('ABUSE', 'FRAUD', 'SPAM', 'OTHER');

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "side" "BookingSide" NOT NULL,
    "text" VARCHAR(1000),
    "redacted" BOOLEAN NOT NULL DEFAULT false,
    "audio_key" VARCHAR(80),
    "audio_mime" VARCHAR(40),
    "audio_bytes" INTEGER,
    "duration_sec" SMALLINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversation_reads" (
    "offer_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "read_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conversation_reads_pkey" PRIMARY KEY ("offer_id","user_id")
);

-- CreateTable
CREATE TABLE "message_reports" (
    "id" UUID NOT NULL,
    "offer_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "side" "BookingSide" NOT NULL,
    "reason" "MessageReportReason" NOT NULL,
    "note" VARCHAR(500),
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by_id" UUID,
    "resolution_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "user_id" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3),
    "code_hash" TEXT,
    "issued_by_id" UUID,
    "expires_at" TIMESTAMPTZ(3),
    "attempts" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE INDEX "messages_offer_id_created_at_idx" ON "messages"("offer_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_sender_id_created_at_idx" ON "messages"("sender_id", "created_at");

-- CreateIndex
CREATE INDEX "messages_created_at_idx" ON "messages"("created_at");

-- CreateIndex
CREATE INDEX "message_reports_resolved_at_created_at_idx" ON "message_reports"("resolved_at", "created_at");

-- CreateIndex
CREATE INDEX "message_reports_offer_id_idx" ON "message_reports"("offer_id");

-- CreateIndex
CREATE INDEX "password_resets_requested_at_idx" ON "password_resets"("requested_at");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_reads" ADD CONSTRAINT "conversation_reads_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversation_reads" ADD CONSTRAINT "conversation_reads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_offer_id_fkey" FOREIGN KEY ("offer_id") REFERENCES "offers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reports" ADD CONSTRAINT "message_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A message is a text or a recording, never empty.
ALTER TABLE "messages" ADD CONSTRAINT "messages_content" CHECK (num_nonnulls("text", "audio_key") = 1);
