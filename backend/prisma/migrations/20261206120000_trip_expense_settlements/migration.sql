ALTER TYPE "ExpenseCategory" ADD VALUE 'RIDE';
ALTER TYPE "ExpenseCategory" ADD VALUE 'RENTAL';
ALTER TYPE "ExpenseCategory" ADD VALUE 'FUEL';
ALTER TABLE "expenses" ALTER COLUMN "currency" SET DEFAULT 'INR';
ALTER TABLE "expenses" ADD COLUMN "requestId" TEXT;
CREATE INDEX "expenses_tripId_date_idx" ON "expenses"("tripId", "date");
CREATE UNIQUE INDEX "expenses_tripId_payerId_requestId_key" ON "expenses"("tripId", "payerId", "requestId");

CREATE TYPE "TripSettlementStatus" AS ENUM ('OPEN', 'SUBMITTED', 'CONFIRMED', 'CANCELLED');

CREATE TABLE "trip_upi_addresses" (
    "tripId" TEXT NOT NULL REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "upiId" TEXT NOT NULL,
    CONSTRAINT "trip_upi_addresses_pkey" PRIMARY KEY ("tripId", "userId")
);

CREATE TABLE "trip_settlements" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "senderId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "recipientId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "amountMinor" INTEGER NOT NULL CHECK ("amountMinor" > 0),
    "upiId" TEXT NOT NULL,
    "reference" TEXT,
    "status" "TripSettlementStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "trip_settlements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "trip_settlements_distinct_parties" CHECK ("senderId" <> "recipientId")
);

CREATE UNIQUE INDEX "trip_settlements_reference_key" ON "trip_settlements"("reference");
CREATE INDEX "trip_settlements_tripId_status_idx" ON "trip_settlements"("tripId", "status");

CREATE UNIQUE INDEX "trip_settlements_open_pair" ON "trip_settlements"(
    "tripId", LEAST("senderId", "recipientId"), GREATEST("senderId", "recipientId")
) WHERE "status" IN ('OPEN', 'SUBMITTED');
