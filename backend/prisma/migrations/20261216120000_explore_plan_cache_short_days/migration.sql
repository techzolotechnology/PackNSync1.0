ALTER TABLE "explore_plan_days"
    ADD COLUMN "stayArea" TEXT;

CREATE TABLE "explore_plan_cache" (
    "cacheKey" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "explore_plan_cache_pkey" PRIMARY KEY ("cacheKey")
);

CREATE INDEX "explore_plan_cache_expiresAt_idx" ON "explore_plan_cache"("expiresAt");
