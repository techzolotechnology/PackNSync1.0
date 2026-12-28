BEGIN;
CREATE TABLE IF NOT EXISTS "WebsiteCampaignDaily" (
    "day" DATE NOT NULL,
    "event" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "campaign" VARCHAR(60) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "WebsiteCampaignDaily_pkey" PRIMARY KEY ("day", "event", "source", "campaign")
);
ALTER TABLE "WebsiteCampaignDaily" ENABLE ROW LEVEL SECURITY;
COMMIT;
