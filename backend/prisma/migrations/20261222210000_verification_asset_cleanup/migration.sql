CREATE TABLE "verification_asset_cleanup" (
    "id" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAttemptAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_asset_cleanup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "verification_asset_cleanup_storageKey_key"
    ON "verification_asset_cleanup"("storageKey");

CREATE INDEX "verification_asset_cleanup_nextAttemptAt_idx"
    ON "verification_asset_cleanup"("nextAttemptAt");
