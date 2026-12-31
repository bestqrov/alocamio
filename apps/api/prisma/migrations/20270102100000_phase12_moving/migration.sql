-- House and office moves. Additive only: requests and vehicles already there keep working as before.
CREATE TYPE "MovingKind" AS ENUM ('FULL', 'PARTIAL', 'FURNITURE', 'OFFICE');
CREATE TYPE "MovingSize" AS ENUM ('FEW', 'ROOM_1', 'ROOMS_2', 'ROOMS_3', 'ROOMS_4');

CREATE TABLE "moving_details" (
    "request_id" UUID NOT NULL,
    "kind" "MovingKind" NOT NULL,
    "size" "MovingSize",
    "volume_m3" SMALLINT,
    "pickup_floor" SMALLINT,
    "pickup_elevator" BOOLEAN NOT NULL DEFAULT false,
    "dropoff_floor" SMALLINT,
    "dropoff_elevator" BOOLEAN NOT NULL DEFAULT false,
    "helpers" SMALLINT NOT NULL DEFAULT 0,
    "packing" BOOLEAN NOT NULL DEFAULT false,
    "dismantling" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "moving_details_pkey" PRIMARY KEY ("request_id"),
    CONSTRAINT "moving_details_values_chk" CHECK (("volume_m3" IS NULL OR "volume_m3" > 0) AND "helpers" >= 0)
);
ALTER TABLE "moving_details" ADD CONSTRAINT "moving_details_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "transport_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stated by the carrier. Off for existing vehicles: only their owner knows.
ALTER TABLE "vehicles" ADD COLUMN "offers_moving" BOOLEAN NOT NULL DEFAULT false;
