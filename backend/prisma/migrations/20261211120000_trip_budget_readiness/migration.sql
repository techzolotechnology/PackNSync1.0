CREATE TABLE "trip_budget_readiness" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "budgetCeiling" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "trip_budget_readiness_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "trip_budget_readiness_tripId_userId_key"
    ON "trip_budget_readiness"("tripId", "userId");
CREATE INDEX "trip_budget_readiness_tripId_idx"
    ON "trip_budget_readiness"("tripId");

ALTER TABLE "trip_budget_readiness"
    ADD CONSTRAINT "trip_budget_readiness_tripId_fkey"
    FOREIGN KEY ("tripId") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "trip_budget_readiness"
    ADD CONSTRAINT "trip_budget_readiness_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
