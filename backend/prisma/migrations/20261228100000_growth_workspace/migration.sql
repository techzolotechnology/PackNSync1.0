CREATE TABLE "growth_workspaces" (
  "id" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "state" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "growth_workspaces_pkey" PRIMARY KEY ("id")
);
