BEGIN;
ALTER TABLE "users" ADD COLUMN "firstEmailVerifiedAt" TIMESTAMP(3),
    ADD COLUMN "signupPromoRegistrationAt" TIMESTAMP(3),
    ADD COLUMN "otpDeliveredByEmail" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "signup_promo_campaigns" (
    "id" TEXT PRIMARY KEY CHECK ("id" = 'new-year-2027-signup'),
    "identityKeyFingerprint" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0 CHECK ("version" >= 0),
    "activatedAt" TIMESTAMP(3),
    "lastChangeAt" TIMESTAMP(3)
);
INSERT INTO "signup_promo_campaigns" ("id") VALUES ('new-year-2027-signup');

CREATE TABLE "signup_promo_claims" (
    "id" TEXT PRIMARY KEY,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "identityHash" TEXT NOT NULL,
    "slot" INTEGER NOT NULL CHECK ("slot" >= 1 AND "slot" <= 50),
    "amount" INTEGER NOT NULL CHECK ("amount" = 100),
    "grantId" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "signup_promo_claims_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "signup_promo_campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "signup_promo_claims_grantId_key" ON "signup_promo_claims"("grantId");
CREATE UNIQUE INDEX "signup_promo_claims_referenceId_key" ON "signup_promo_claims"("referenceId");
CREATE UNIQUE INDEX "signup_promo_claims_campaignId_userId_key" ON "signup_promo_claims"("campaignId", "userId");
CREATE UNIQUE INDEX "signup_promo_claims_campaignId_identityHash_key" ON "signup_promo_claims"("campaignId", "identityHash");
CREATE UNIQUE INDEX "signup_promo_claims_campaignId_slot_key" ON "signup_promo_claims"("campaignId", "slot");
COMMIT;
