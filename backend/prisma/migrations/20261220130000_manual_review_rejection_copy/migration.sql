-- Replace the legacy third-party KYC prompt with the current PickAndSync review flow.
-- Keep this as a forward migration; earlier production migrations are immutable history.
UPDATE "verifications"
SET "rejectionReason" = CASE
  WHEN "documentType" IN ('AADHAAR', 'AADHAAR_FRONT', 'AADHAAR_BACK')
    THEN 'Please submit clear Aadhaar photos with the number and QR code masked for PickAndSync review.'
  WHEN "documentType" IN ('DL', 'DL_FRONT', 'DL_BACK')
    THEN 'Please submit clear driving licence photos for PickAndSync review.'
  ELSE 'Please submit this document again for PickAndSync review.'
END
WHERE "status" = 'REJECTED'
  AND "rejectionReason" = 'Please complete verification through Cashfree Secure ID.';
