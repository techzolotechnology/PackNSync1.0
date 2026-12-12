ALTER TABLE "rental_inspections"
  ADD COLUMN "partySnapshots" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "partyConfirmations" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "inspection_images"
  ADD COLUMN "submittedBy" TEXT NOT NULL DEFAULT '';

UPDATE "inspection_images" AS image
SET "submittedBy" = COALESCE(
  CASE image."stage"
    WHEN 'checkin' THEN inspection."checkin" ->> 'submittedBy'
    WHEN 'checkout' THEN inspection."checkout" ->> 'submittedBy'
  END,
  booking."renterId"
)
FROM "rental_inspections" AS inspection
JOIN "rental_bookings" AS booking ON booking."id" = inspection."bookingId"
WHERE image."inspectionId" = inspection."id";

ALTER TABLE "inspection_images" ALTER COLUMN "submittedBy" DROP DEFAULT;
DROP INDEX "inspection_images_inspectionId_stage_angle_key";
CREATE UNIQUE INDEX "inspection_images_inspectionId_stage_submittedBy_angle_key"
  ON "inspection_images"("inspectionId", "stage", "submittedBy", "angle");
