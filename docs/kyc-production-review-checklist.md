# PickAndSync manual identity review — production gate

This is an implementation handoff for qualified privacy/legal and storage/security reviewers. It is not a legal opinion, certification, or evidence that production controls have been exercised.

## Current design observed in the feature branch

- People submit Aadhaar front/back and PAN front/back as separate image uploads. The page tells users to mask Aadhaar numbers and QR codes.
- People who rent or drive must also submit driving-licence front/back. The backend considers a person driver-verified only after all four identity sides and both licence sides are approved.
- Each road vehicle needs an RC image and at least three vehicle photos before approval/listing. RC approval is linked to the host's vehicle and registration number.
- The user must accept a versioned review notice before identity/RC submission. Submission returns a pending state; PickAndSync's manual review is not represented as UIDAI or government verification.
- Uploads accept JPEG/PNG/WEBP, are parsed and re-encoded as JPEG, and are stored in Cloudinary authenticated/private image storage. New identity and RC uploads use Multer memory storage; Aadhaar masks and QR/OCR checks run before streaming the processed image to storage, and request/output buffers are cleared afterward. The unmasked native source still travels to the backend over HTTPS and may exist transiently in library memory; this is not on-device redaction. Admin document access requires the shared admin route's authentication, ADMIN role and MFA middleware. Document reads generate a 60-second private URL, return `private, no-store`, and write an audit event.
- Approval/rejection records the decision and reviewer audit in one database transaction before deleting the private image. Decided images are inaccessible through the reviewer endpoint; failed deletion retains a private reference for sweep retry. Pending images expire after 30 days. These behaviors have mocked/unit coverage, not production-storage evidence.
- A durable cleanup reservation with only the opaque provider reference is created before the image upload. It is removed in the same transaction that creates the verification row; if that transaction fails, immediate deletion is attempted and the retention sweep retries any remaining cleanup. The sweep waits one hour before touching an abandoned in-progress upload, then retries ready cleanup references on each pass. The queue contains no user/document identity fields. This has synthetic tests, not production-storage evidence.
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

### Aadhaar regulatory research — 20 December 2026

This is issue-spotting from primary UIDAI/MeitY materials, not legal advice or a determination that PickAndSync may collect these documents.

- UIDAI's Aadhaar (Sharing of Information) Regulations require an entity collecting an Aadhaar number or a document containing it to state the lawful purpose, explain whether submission is mandatory or voluntary and any alternatives, obtain consent, protect confidentiality, transmit securely, and not retain it longer than necessary for the consented purpose. See [UIDAI regulations 2016, regulations 5–6](https://www.uidai.gov.in/images/8_The_Aadhaar_Sharing_of_Information_Regulations_2016.pdf).
- UIDAI's [Circular No. 14 of 2025](https://uidai.gov.in/images/Circular-No.14_of-2025.pdf) says full Aadhaar numbers and connected Aadhaar data held by a requesting entity belong only in a separate Aadhaar Data Vault, while permitted local demographic/photo data must be encrypted and the Aadhaar number must not be stored in other systems. The current app's intent is to redact the number and QR before storage, but this checklist has no production proof of at-rest encryption, provider controls, or deletion from backups. Counsel and the storage/security reviewer must determine whether this manual image flow falls under the circular and what storage standard applies.
- UIDAI's amended [Authentication and Offline Verification Regulations](https://uidai.gov.in/images/The_Aadhaar_Authentication_and_Offline_Verifications_Regulations_2021-_Clean_copy-30122025.pdf) also state that Aadhaar numbers from physical forms or photocopies must have the first eight digits masked before those copies are stored. The app's mask checks must be validated against real document layouts using synthetic fixtures; masking logic or OCR alone is not evidence of legal compliance.
- The [UIDAI Aadhaar offline verification handbook (January 2026)](https://www.uidai.gov.in/images/OVSE_Playbook.pdf) describes secure QR, paperless offline e-KYC, e-Aadhaar and Aadhaar-app credentials as verification methods. The current feature instead asks people to obscure the number and QR, uploads the remaining card image for human review, and does not validate a UIDAI signature. It must not be described as Aadhaar/UIDAI verification; counsel must decide whether this collection and manual check are lawful and necessary for the stated platform purposes.
- UIDAI's current regulations state that an Offline Verification Seeking Entity must verify UIDAI's digital signature in the secure QR before accepting Aadhaar as proof of identity. Counsel must determine PickAndSync's legal status and the route that applies. If Aadhaar is to be accepted as proof, implement an applicable UIDAI-compatible signature-verification flow; otherwise use an alternative identity method that counsel approves. Do not treat a visually reviewed, masked image as Aadhaar-authenticated. Do not infer that OVSE registration is always required: UIDAI distinguishes Aadhaar-app verifiable-credential flows from secure-QR/e-Aadhaar checks.
- UIDAI's [OVSE handbook](https://www.uidai.gov.in/images/OVSE_Playbook.pdf#page=17) distinguishes registered OVSE Aadhaar-app verifiable-credential checks from secure-QR/e-Aadhaar authenticity checks. The handbook says OVSE registration is not mandatory for QR/e-Aadhaar checks, while the current regulations still require verifying the UIDAI digital signature before accepting Aadhaar as proof. UIDAI's [OVSE FAQ](https://uidai.gov.in/hi/ovse-faq) says registered entities can collect/store verifiable credentials only with explicit consent and cannot perform offline verification on behalf of another entity. Confirm the applicable route with qualified counsel and UIDAI before collection; the current masked-photo/manual-review flow does not verify that signature or use UIDAI's verification tools. See the [UIDAI QR reader guidance](https://uidai.gov.in/hi/qr-code-reader) and [amended regulations](https://uidai.gov.in/images/The_Aadhaar_Authentication_and_Offline_Verifications_Regulations_2021-_Clean_copy-30122025.pdf#page=17).
- The [Digital Personal Data Protection Rules, 2025 Gazette](https://www.meity.gov.in/static/uploads/2025/11/53450e6e5dc0bfa85ebd78686cadad39.pdf) was notified 13 November 2025 with staggered commencement: Rules 3, 5–16, 22 and 23 are scheduled to commence 18 months later (13 May 2027). Counsel should map the operative provisions and dates to the planned launch and notice; do not treat the whole instrument as already commenced based only on its publication.
- Preserve a viable alternative for a person who does not or cannot submit Aadhaar unless counsel confirms a specific legal basis for requiring it. The app's current mandatory identity gate needs explicit review against that principle and the product's actual service model.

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
- Aadhaar masking: the browser flow creates a new JPEG with opaque number and QR masks before upload. Native screens show mask overlays and send the selected source image plus mask coordinates over HTTPS; the backend now uses Multer memory storage, applies masks and performs QR/OCR checks in memory, streams only the normalized processed image to authenticated private storage, and clears request/output buffers after processing. This removes raw-upload temporary files on disk but does not prevent the original image from reaching the backend in transit or existing transient library memory. The API requires 2–8 normalized mask rectangles. It scans a bounded, lossless image for decodable QR codes and OCR-visible 12-digit sequences using a bundled English model and reused serialized worker; no OCR text is retained or logged. Synthetic tests cover QR detection, OCR-result rejection, and scan-size limits; runtime integration confirms visible-number rejection and masked-image acceptance. Native Android rendering, camera/gallery behavior and authenticated upload remain unverified. Exercise with synthetic images on desktop and real devices before rollout.
- **Mask placement limitation:** QR/OCR detection is a backstop, not proof that every Aadhaar number or QR code has been hidden. OCR can miss low-quality, rotated, obscured or non-English text; a QR can be non-decodable yet still contain sensitive content. Keep the upload fail-closed when scanning fails, and do not enable production Aadhaar collection until qualified review approves the masking policy and an end-to-end evaluation establishes acceptable coverage or an alternative flow.

## Gate status

- Branch implementation and automated tests: present; see [six-phase goal](./standalone-business-six-phase-goal.md).
- Production deployment/storage exercise: **not verified**.
- Aadhaar masking: **browser editor and server-side mask application implemented with synthetic pixel checks; semantic placement and authenticated end-to-end testing remain open; native Aadhaar editor is implemented but device upload remains unverified**.
- Qualified privacy/legal review: **not completed**.
- Aadhaar route decision: **open**. Current masked-card manual review is not a UIDAI signature-verified offline flow; no production Aadhaar collection until counsel records an approved route and notice.
- Production KYC activation: **must remain gated** until both items above have evidence and owner approval.
