CREATE TYPE "BlogPostStatus" AS ENUM ('PENDING', 'PUBLISHED', 'REJECTED');

CREATE TABLE "TravelBlogPost" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "BlogPostStatus" NOT NULL DEFAULT 'PENDING',
    "screened" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    CONSTRAINT "TravelBlogPost_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TravelBlogPost_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "TravelBlogPost_publication_check" CHECK (("status" = 'PUBLISHED') = ("publishedAt" IS NOT NULL))
);

CREATE INDEX "TravelBlogPost_status_publishedAt_id_idx" ON "TravelBlogPost"("status", "publishedAt", "id");
CREATE INDEX "TravelBlogPost_status_createdAt_id_idx" ON "TravelBlogPost"("status", "createdAt", "id");
CREATE INDEX "TravelBlogPost_authorId_createdAt_id_idx" ON "TravelBlogPost"("authorId", "createdAt", "id");

ALTER TABLE "TravelBlogPost" ENABLE ROW LEVEL SECURITY;
