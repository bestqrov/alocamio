-- CreateTable
CREATE TABLE "pricing_rule_sets" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "notes" VARCHAR(500),
    "active" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "activated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_rule_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_calculations" (
    "id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "rule_set_id" UUID,
    "pricing_version" INTEGER,
    "available" BOOLEAN NOT NULL,
    "reason" VARCHAR(40),
    "suggested_centimes" INTEGER,
    "min_centimes" INTEGER,
    "max_centimes" INTEGER,
    "currency" CHAR(3) NOT NULL DEFAULT 'MAD',
    "factors" JSONB,
    "inputs" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_calculations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pricing_rule_sets_version_key" ON "pricing_rule_sets"("version");

-- CreateIndex
CREATE INDEX "pricing_calculations_request_id_created_at_idx" ON "pricing_calculations"("request_id", "created_at");

-- AddForeignKey
ALTER TABLE "pricing_calculations" ADD CONSTRAINT "pricing_calculations_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pricing_calculations" ADD CONSTRAINT "pricing_calculations_rule_set_id_fkey" FOREIGN KEY ("rule_set_id") REFERENCES "pricing_rule_sets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written integrity rules.
CREATE UNIQUE INDEX "pricing_rule_sets_one_active" ON "pricing_rule_sets" ("active") WHERE "active";
ALTER TABLE "pricing_rule_sets" ADD CONSTRAINT "pricing_rule_sets_version_chk" CHECK ("version" > 0);
ALTER TABLE "pricing_calculations" ADD CONSTRAINT "pricing_calculations_values_chk" CHECK (
  ("available" AND "suggested_centimes" > 0 AND "min_centimes" > 0 AND "max_centimes" >= "suggested_centimes" AND "min_centimes" <= "suggested_centimes" AND "pricing_version" IS NOT NULL)
  OR (NOT "available" AND "suggested_centimes" IS NULL AND "reason" IS NOT NULL));
ALTER TABLE "pricing_calculations" ADD CONSTRAINT "pricing_calculations_currency_chk" CHECK ("currency" = 'MAD');
