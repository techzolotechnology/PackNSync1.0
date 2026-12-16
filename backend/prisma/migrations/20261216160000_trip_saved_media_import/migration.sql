CREATE TABLE "trip_saved_media" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "sourceKind" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "imageUrl" TEXT,
    "extractedText" TEXT NOT NULL,
    "matches" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trip_saved_media_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "trip_saved_media_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trip_saved_media_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "trip_saved_media_tripId_createdAt_idx" ON "trip_saved_media"("tripId", "createdAt");
CREATE INDEX "trip_saved_media_authorId_createdAt_idx" ON "trip_saved_media"("authorId", "createdAt");
