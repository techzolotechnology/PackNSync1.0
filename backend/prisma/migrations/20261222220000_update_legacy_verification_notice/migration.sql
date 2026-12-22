-- Replace the obsolete Cashfree Secure ID instruction on records rejected by
-- the legacy-placeholder cleanup. Existing verification decisions stay intact.
UPDATE "verifications"
SET "rejectionReason" = 'Please upload the required document images for PickAndSync review.'
WHERE "documentType" IN ('AADHAAR', 'DL')
  AND "status" = 'REJECTED'
  AND "digiLockerId" LIKE 'digilocker://%'
  AND "rejectionReason" = 'Please complete verification through Cashfree Secure ID.';
