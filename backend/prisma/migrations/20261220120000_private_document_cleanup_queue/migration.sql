CREATE TABLE "private_document_cleanups" (
    "id" TEXT NOT NULL,
    "storageProvider" TEXT NOT NULL,
    "storageReference" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "private_document_cleanups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "private_document_cleanups_createdAt_idx"
    ON "private_document_cleanups"("createdAt");
