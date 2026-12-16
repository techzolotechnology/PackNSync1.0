CREATE TABLE "user_saved_places" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "placeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "rating" DOUBLE PRECISION,
    "photoUrl" TEXT,
    "source" TEXT NOT NULL DEFAULT 'EXPLORE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "user_saved_places_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "waitlist_signups" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "interests" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "inviteSource" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "waitlist_signups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "user_saved_places_userId_placeId_key" ON "user_saved_places"("userId", "placeId");
CREATE INDEX "user_saved_places_userId_createdAt_idx" ON "user_saved_places"("userId", "createdAt");
CREATE UNIQUE INDEX "waitlist_signups_email_key" ON "waitlist_signups"("email");
CREATE INDEX "waitlist_signups_createdAt_idx" ON "waitlist_signups"("createdAt");
ALTER TABLE "user_saved_places" ADD CONSTRAINT "user_saved_places_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
