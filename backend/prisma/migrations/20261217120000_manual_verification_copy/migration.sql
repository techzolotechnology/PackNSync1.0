-- Replace the obsolete third-party verification instruction on records reset
-- by 20261124150000_clear_mock_identity_reviews.
UPDATE "verifications"
SET "rejectionReason" = CASE
  WHEN "documentType" IN ('AADHAAR', 'AADHAAR_FRONT', 'AADHAAR_BACK')
    THEN 'Upload clear Aadhaar front and back photos for manual review. Mask the Aadhaar number and QR code.'
  WHEN "documentType" IN ('DL', 'DL_FRONT', 'DL_BACK')
    THEN 'Upload clear driving licence front and back photos for manual review.'
  ELSE "rejectionReason"
END
WHERE "status" = 'REJECTED'
  AND "rejectionReason" = 'Please complete verification through Cashfree Secure ID.';
