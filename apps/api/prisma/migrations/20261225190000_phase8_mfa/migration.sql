-- AlterTable
ALTER TABLE "auth_sessions" ADD COLUMN     "mfa" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mfa_enabled_at" TIMESTAMPTZ(3),
ADD COLUMN     "mfa_last_step" INTEGER,
ADD COLUMN     "mfa_recovery_hashes" TEXT[],
ADD COLUMN     "mfa_secret" VARCHAR(200);

-- An enabled second factor always has its (sealed) secret.
ALTER TABLE "users" ADD CONSTRAINT "users_mfa_chk" CHECK ("mfa_enabled_at" IS NULL OR "mfa_secret" IS NOT NULL);
