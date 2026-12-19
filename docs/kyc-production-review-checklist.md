# PickAndSync manual identity review — production gate

This is an implementation handoff for qualified privacy/legal and storage/security reviewers. It is not a legal opinion, certification, or evidence that production controls have been exercised.

## Current design observed in the feature branch

- People submit Aadhaar front/back and PAN front/back as separate image uploads. The page tells users to mask Aadhaar numbers and QR codes.
- People who rent or drive must also submit driving-licence front/back. The backend considers a person driver-verified only after all four identity sides and both licence sides are approved.
- Each road vehicle needs an RC image and at least three vehicle photos before approval/listing. RC approval is linked to the host's vehicle and registration number.
- The user must accept a versioned review notice before identity/RC submission. Submission returns a pending state; PickAndSync's manual review is not represented as UIDAI or government verification.
- Uploads accept JPEG/PNG/WEBP, are parsed and re-encoded as JPEG, and are stored in Cloudinary authenticated/private image storage. Admin document access requires the shared admin route's authentication, ADMIN role and MFA middleware. Document reads generate a 60-second private URL, return `private, no-store`, and write an audit event.
- Approval/rejection records the decision and reviewer audit in one database transaction before deleting the private image. Decided images are inaccessible through the reviewer endpoint; failed deletion retains a private reference for sweep retry. Pending images expire after 30 days. These behaviors have mocked/unit coverage, not production-storage evidence.
- Cashfree remains used for payment products. The identity-document path in this branch uses manual review, not Cashfree verification.

## Required qualified privacy/legal decisions

Record the reviewer, organization, review date, jurisdiction(s), written advice, and approved policy/version before enabling production uploads.

- Is collection of each item (Aadhaar front/back, PAN front/back, driving-licence front/back, RC and vehicle photos) necessary and permitted for the stated account, driver and host purposes? Can any item be omitted or replaced with a less intrusive check?
- Is the masked-Aadhaar instruction and the specific image contents acceptable for the verification purpose? Confirm exactly what must be obscured and how a user can do that before upload.
- Does the consent and privacy notice clearly explain purpose, reviewer identity/role, storage provider, location/transfer, retention, deletion, user rights, contact/grievance route and consequences of declining?
- Are the Cloudinary account configuration, region, subprocessors, access model, contractual terms and breach support approved for these identity documents?
- Is 30 days an approved pending-review maximum? What retention is allowed for verification status, audit events, rejection reason and consent record after the image itself is deleted?
- Are access logging, reviewer least privilege, MFA recovery, incident response, breach notification and user deletion workflows sufficient and assigned to named owners?
- Does the policy accurately distinguish manual platform review from government, UIDAI, issuer or official licence verification?

## Required production storage/security evidence

Run only with synthetic, non-identifying images in staging or an approved isolated test account; never use an employee's real identity documents as test fixtures.

- Confirm uploaded image objects are private by default and cannot be fetched from a public URL or guessed identifier.
- Confirm only authorized, MFA-verified reviewers can view a pending image; unauthenticated, ordinary-user, admin-without-MFA and expired-link requests fail.
- Confirm each read is audited without logging image bytes, Aadhaar/PAN/licence numbers, signed URLs, tokens or document contents.
- Exercise submit, approve, reject, resubmit and 30-day expiry; confirm object deletion in the provider and reference cleanup in the database.
- Simulate provider deletion failure and verify the review decision remains committed, the private image is inaccessible through the reviewer endpoint, and the sweep later removes the provider object and database reference.
- Inspect provider backups, temporary upload directory permissions and cleanup, logs, exports, analytics, support tooling and account-deletion behavior for copies.
- Record the exact production environment, test date, synthetic test-case IDs, request/response status codes, provider deletion evidence and reviewer. Remove all synthetic artifacts after the test.

## Product acceptance cases

- Identity: all four Aadhaar/PAN sides, consent required, clear status per side, retry after rejection/expiry, and no identity approval until all required sides are approved.
- Driver: both licence sides mandatory before rental/drive actions; each missing, pending, rejected and approved state blocks/allows the intended action correctly.
- Host: RC is tied to the owner's vehicle and plate; missing RC or fewer than three vehicle photos blocks approval/listing; rejection deactivates listings; approval permits listing only after the RC and photo requirements pass.
- Privacy: signed-in customer and host apps capture/upload documents in-app using their own sessions; status refresh reflects the same account; ordinary admin summaries do not return identity document contents or numbers.
- Failure behavior: oversized/unsupported/corrupt files, unavailable private storage, network interruption, duplicate submission and review races fail safely and leave no public or abandoned temp file.
- Aadhaar masking: the browser flow creates a new JPEG with opaque number and QR masks, reopens the exported image and samples pixels inside each mask. The upload API also requires 2–8 normalized mask rectangles and reapplies them before private storage. It then scans a bounded, lossless image for decodable QR codes and runs OCR for visible 12-digit sequences using a bundled English language model and a reused, serialized worker; model cache stays in the OS temporary directory; no OCR text is retained or logged. Synthetic tests cover QR detection, OCR-result rejection, and scan-size limits; the runtime integration test confirms visible-number rejection and masked-image acceptance with synthetic images. Customer and host native Aadhaar mask editors are implemented, but actual Android rendering, camera/gallery behavior and authenticated upload remain unverified. The host app directs users to the website for identity documents. Manually exercise the flow with synthetic images on desktop and mobile browsers before rollout.
- **Mask placement limitation:** QR/OCR detection is a backstop, not proof that every Aadhaar number or QR code has been hidden. OCR can miss low-quality, rotated, obscured or non-English text; a QR can be non-decodable yet still contain sensitive content. Keep the upload fail-closed when scanning fails, and do not enable production Aadhaar collection until qualified review approves the masking policy and an end-to-end evaluation establishes acceptable coverage or an alternative flow.

## Gate status

- Branch implementation and automated tests: present; see [six-phase goal](./standalone-business-six-phase-goal.md).
- Production deployment/storage exercise: **not verified**.
- Aadhaar masking: **browser editor and server-side mask application implemented with synthetic pixel checks; semantic placement and authenticated end-to-end testing remain open; native Aadhaar editor is implemented but device upload remains unverified**.
- Qualified privacy/legal review: **not completed**.
- Production KYC activation: **must remain gated** until both items above have evidence and owner approval.
