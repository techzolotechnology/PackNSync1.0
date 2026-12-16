CREATE TABLE "trip_place_ideas" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT,
    "description" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trip_place_ideas_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "trip_place_ideas_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trip_place_ideas_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "trip_place_idea_votes" (
    "ideaId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trip_place_idea_votes_pkey" PRIMARY KEY ("ideaId", "userId"),
    CONSTRAINT "trip_place_idea_votes_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "trip_place_ideas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trip_place_idea_votes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "trip_place_idea_comments" (
    "id" TEXT NOT NULL,
    "ideaId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "trip_place_idea_comments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "trip_place_idea_comments_ideaId_fkey" FOREIGN KEY ("ideaId") REFERENCES "trip_place_ideas"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "trip_place_idea_comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "trip_place_ideas_tripId_dayNumber_createdAt_idx" ON "trip_place_ideas"("tripId", "dayNumber", "createdAt");
CREATE INDEX "trip_place_idea_comments_ideaId_createdAt_idx" ON "trip_place_idea_comments"("ideaId", "createdAt");
