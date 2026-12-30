-- New enum values live in their own migration: PostgreSQL cannot use a value in the transaction that adds it.
-- Existing vehicles, documents and cargo keep the values they have.
ALTER TYPE "VehicleCategory" ADD VALUE 'MOTORCYCLE' BEFORE 'TRIPORTEUR';
ALTER TYPE "VehicleCategory" ADD VALUE 'HEAVY_TRUCK' AFTER 'TRUCK';
ALTER TYPE "VehicleCategory" ADD VALUE 'SEMI_TRAILER' AFTER 'HEAVY_TRUCK';

ALTER TYPE "CargoCategory" ADD VALUE 'FISH_SEAFOOD' AFTER 'FROZEN';

ALTER TYPE "VehicleDocumentType" ADD VALUE 'TRAILER_CARTE_GRISE' BEFORE 'OTHER';
ALTER TYPE "VehicleDocumentType" ADD VALUE 'TRAILER_INSURANCE' BEFORE 'OTHER';
ALTER TYPE "VehicleDocumentType" ADD VALUE 'TRAILER_TECHNICAL_INSPECTION' BEFORE 'OTHER';
ALTER TYPE "VehicleDocumentType" ADD VALUE 'SANITARY_APPROVAL' BEFORE 'OTHER';

CREATE TYPE "ServiceType" AS ENUM ('MOTO_DELIVERY', 'LOCAL_TRANSPORT', 'INTERCITY');
CREATE TYPE "VehicleBodyType" AS ENUM ('BOX', 'CURTAINSIDER', 'FLATBED', 'TIPPER', 'TANKER', 'LIVESTOCK', 'CONTAINER', 'OTHER');
