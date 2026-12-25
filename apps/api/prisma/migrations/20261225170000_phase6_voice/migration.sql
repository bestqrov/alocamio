-- CreateEnum
CREATE TYPE "VoicePurpose" AS ENUM ('REQUEST', 'TRIP');

-- CreateEnum
CREATE TYPE "VoiceNoteStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISCARDED');

-- CreateTable
CREATE TABLE "voice_notes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "VoicePurpose" NOT NULL,
    "status" "VoiceNoteStatus" NOT NULL DEFAULT 'PENDING',
    "consent_at" TIMESTAMPTZ(3),
    "audio_key" VARCHAR(80),
    "audio_mime" VARCHAR(40),
    "audio_bytes" INTEGER,
    "duration_sec" SMALLINT,
    "audio_deleted_at" TIMESTAMPTZ(3),
    "transcript" VARCHAR(2000),
    "transcript_source" VARCHAR(10),
    "stt_provider" VARCHAR(40),
    "extraction" JSONB,
    "request_id" UUID,
    "trip_id" UUID,
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "voice_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "voice_notes_request_id_key" ON "voice_notes"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "voice_notes_trip_id_key" ON "voice_notes"("trip_id");

-- CreateIndex
CREATE INDEX "voice_notes_user_id_created_at_idx" ON "voice_notes"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "voice_notes_status_created_at_idx" ON "voice_notes"("status", "created_at");

-- AddForeignKey
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written constraints -------------------------------------------------

-- Audio is only ever stored with the user's recorded consent.
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_consent_chk" CHECK ("audio_key" IS NULL OR "consent_at" IS NOT NULL);
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_audio_deleted_chk" CHECK ("audio_deleted_at" IS NULL OR "audio_key" IS NULL);
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_audio_values_chk" CHECK (
  ("audio_bytes" IS NULL OR "audio_bytes" BETWEEN 1 AND 3145728)
  AND ("duration_sec" IS NULL OR "duration_sec" BETWEEN 1 AND 120)
);
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_source_chk" CHECK ("transcript_source" IS NULL OR "transcript_source" IN ('STT', 'TYPED', 'EDITED'));
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_confirmed_chk" CHECK (("status" = 'CONFIRMED') = ("confirmed_at" IS NOT NULL));
ALTER TABLE "voice_notes" ADD CONSTRAINT "voice_notes_target_chk" CHECK (
  ("request_id" IS NULL OR "purpose" = 'REQUEST') AND ("trip_id" IS NULL OR "purpose" = 'TRIP')
);
