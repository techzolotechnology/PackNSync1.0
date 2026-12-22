CREATE TABLE "verification_assets" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "side" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_assets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "verification_assets_verificationId_side_key"
    ON "verification_assets"("verificationId", "side");

CREATE INDEX "verification_assets_verificationId_idx"
    ON "verification_assets"("verificationId");

ALTER TABLE "verification_assets"
    ADD CONSTRAINT "verification_assets_verificationId_fkey"
    FOREIGN KEY ("verificationId") REFERENCES "verifications"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "verification_assets"
    ADD CONSTRAINT "verification_assets_side_check"
    CHECK ("side" IN ('FRONT', 'BACK', 'VEHICLE_1', 'VEHICLE_2', 'VEHICLE_3', 'VEHICLE_4', 'VEHICLE_5', 'VEHICLE_6', 'VEHICLE_7', 'VEHICLE_8'));
