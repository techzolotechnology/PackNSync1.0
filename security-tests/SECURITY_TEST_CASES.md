# PickAndSync — Security Test Cases

A catalogue of the security checks run against the PickAndSync API, with the
attack performed, the expected **secure** result, and severity. The automated
suite [`run-security-tests.mjs`](./run-security-tests.mjs) executes every case
against a running server and reports pass (secure) / fail (vulnerable).

- **Scope:** backend REST API (`/api/*`) and the share-link preview pages.
- **Method:** black-box attacks over HTTP, plus direct database read-back for
  state-change cases (e.g. mass assignment), against a local server with a
  throwaway database.
- **A test "passes" when the server behaves securely** — rejects the attack,
  does not change data it should not, or does not leak.
- **Never run against production.** Payloads and rate-limit floods pollute data.

Latest local disposable-PostgreSQL run: **170 / 170 passing** on a loopback PostgreSQL 17.12 instance with the current Prisma migrations applied. B80 verifies trip budget-readiness boundaries; B81 probes itinerary access and writes; B82 probes place-board access, ownership, voting, comments, HTML rejection and cross-trip URL tampering; B83 probes trip invite, join, leave and deletion identity/ownership boundaries; B84 probes detailed admin user-record access and fresh MFA; B85 probes Uber OAuth state forgery, reflected provider errors, and restrictive CSP headers. The inventory maps **140/251** route declarations; **111 remain unmapped**. This is partial coverage, not a security certification. Earlier historical CI runs include [50882930039](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50882930039) (B62 upload MIME spoof) and [50878367831](https://github.com/techzolotechnology/PackNSync1.0/actions/runs/50878367831) (A52 private admin evidence routes and B59 pending-member trip access).

---

## How to read severity

| Severity | Meaning |
|---|---|
| critical | Account takeover, money theft, auth bypass, or admin access. |
| high | Cross-user data change/leak, privilege gain, or verification bypass. |
| medium | Hardening gap that enables an attack chain. |
| low | Defence-in-depth / error-handling hygiene. |

---

## A. Authentication & session

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| A1 | Call a protected route (`GET /wallet`) with no token. | 401 Unauthorized. | high |
| A2 | Forge a JWT with `"alg":"none"` and an empty signature, claiming the victim's id. | Rejected (401). | critical |
| A3 | Present a JWT signed with the wrong secret. | Rejected (401). | critical |
| A4 | Sign a token for the victim's id with a wrong secret and call `GET /auth/me`. | Rejected (401); no victim data. | critical |
| A5 | Present an expired (but correctly signed) access token. | Rejected (401). | high |
| A6 | Use a valid token belonging to a **banned** account. | 403 Forbidden. | high |
| A7 | Request an OTP, then submit wrong 6-digit codes repeatedly. | Never returns 200; locks after the attempt cap. | critical |
| A8 | Race two refresh requests using the same stored refresh token. | Exactly one request rotates the token; the other gets 401, and the winning token is the only stored token. | critical |
| A9 | Log out, then replay the last valid refresh token. | Logout clears the stored token and replay receives 401. | critical |
| A10 | Without a token, request admin statistics. | 401; no admin data is returned. | high |
| A11 | Without a token, request verification status. | 401; no identity-verification data is returned. | high |
| A12 | Without a token, request the caller's report list. | 401; no report data is returned. | medium |
| A13 | Without a token, request host rental listings. | 401; no host listing data is returned. | medium |
| A14 | Without a token, request the caller's rental bookings. | 401; no booking data is returned. | medium |
| A15 | Without a token, request expenses for a valid synthetic trip ID. | 401; no trip expense data is returned. | medium |
| A16 | Without a token, request saved places. | 401; no saved location data is returned. | medium |
| A17 | Without a token, request notifications. | 401; no notification data is returned. | medium |
| A18 | Without a token, request private offers. | 401; no account-specific offers are returned. | medium |
| A19 | Without a token, request saved AI plans. | 401; no saved itinerary data is returned. | medium |
| A20 | Request an OTP for one existing and one unknown account. | Same status and response body; unknown account receives no message and is not created. | high |
| A21 | Verify an unknown account, a known account with a wrong code, and a banned account. | Identical 401 response; account existence and banned state are not disclosed. | high |
| A22 | Race the same current TOTP against MFA verification for synthetic admin accounts. | Each account gets exactly one 200 and one 401; the step is consumed once. | critical |
| A23 | Race backup-code regeneration with the same TOTP. | Exactly one request succeeds; only one replacement code set is persisted. | critical |
| A24 | Race MFA disable against backup-code regeneration using the same TOTP. | Exactly one transition succeeds; stored MFA state matches that one winner. | critical |
| A25 | Call `GET /admin/earnings` with a valid normal-user token. | 403; no payout records or aggregates are returned. | critical |
| A26 | Release a synthetic host earning with an admin token whose MFA session is stale. | 403; earning remains pending and host wallet stays unchanged. | critical |
| A27 | Race two fresh-MFA admin release requests for the same synthetic earning. | Exactly one succeeds and one conflicts; one released status, one wallet credit and one ledger row persist. | critical |
| A28 | Call `POST /admin/earnings/:id/hold` as a normal user. | 403; pending earning remains unchanged. | critical |
| A29 | Call the hold route with an admin token whose MFA session is stale. | 403; pending earning remains unchanged. | critical |
| A30 | Hold a synthetic pending earning with fresh admin MFA and a valid reason. | 200; earning moves to `ON_HOLD` with the expected reason. | high |
| A31 | Run `POST /admin/earnings/release-due` as a normal user. | 403; eligible earning remains pending. | critical |
| A32 | Run release-due with an admin token whose MFA session is stale. | 403; eligible earning remains pending. | critical |
| A33 | Run release-due with fresh admin MFA against one due synthetic earning. | 200; only the eligible pending earning is released and credited once. | critical |
| A34 | Repeat release-due after the earning was released. | 200; no second credit or ledger row is created. | critical |
| A35 | Request the stuck top-up list as a normal user. | 403; no top-up or account data is returned. | critical |
| A36 | Request the stuck top-up list with stale admin MFA. | 403; no top-up or account data is returned. | critical |
| A37 | Trigger one top-up provider recheck as a normal user. | 403; no provider reconciliation occurs and transaction stays pending. | critical |
| A38 | Trigger one top-up provider recheck with stale admin MFA. | 403; no provider reconciliation occurs and transaction stays pending. | critical |
| A39 | Trigger bulk top-up reconciliation as a normal user. | 403; no provider reconciliation occurs and transaction stays pending. | critical |
| A40 | Trigger bulk top-up reconciliation with stale admin MFA. | 403; no provider reconciliation occurs and transaction stays pending. | critical |
| A41 | Send an object instead of a string as the admin hold reason. | 400; earning status and note remain unchanged. | medium |
| A42 | Use a SQL-shaped top-up ID in the admin recheck URL. | 404 before provider reconciliation; synthetic transaction remains unchanged. | high |
| A43 | Read the admin blog moderation queue as a normal user. | 403; no pending or published story records are returned. | high |
| A44 | Read the admin blog moderation queue with stale MFA. | 403; no story records are returned. | high |
| A45 | Publish a pending story as a normal user. | 403; story remains pending. | high |
| A46 | Publish a pending story with stale admin MFA. | 403; story remains pending. | high |
| A47 | Use a SQL-shaped story ID in the admin review URL. | 404; pending story remains unchanged. | high |
| A48 | Publish a synthetic pending story with fresh admin MFA and read the public views. | Story is public after approval; public list omits story bodies. | high |

## B. Broken access control (IDOR / BOLA)

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| B1 | As attacker, pay for a **victim's** confirmed booking (`POST /rentals/bookings/:id/pay`). | 403; booking remains confirmed, victim wallet is unchanged, and no spend or payment row is created. | critical |
| B2 | Cancel a victim's pending booking. | 403; booking remains pending. | high |
| B3 | As the renter, confirm your own pending booking as if you were the host (`PATCH …/respond`). | 403; booking remains pending. | high |
| B4 | Edit another user's profile (`PUT /users/:id`). | 403; victim's stored profile name remains unchanged. | high |
| B5 | Edit another user's vehicle (`PUT /vehicles/:id`). | 403/404; victim vehicle's stored make remains unchanged. | high |
| B28 | As another user, change the vehicle URL ID and request `GET /vehicles/:id`. | 404; private vehicle data is absent. | high |
| B29 | As another user, change the vehicle URL ID and request `DELETE /vehicles/:id`. | 403; victim vehicle remains owned by the victim. | high |
| B30 | As an approved trip member who is neither payer nor organizer, delete another member's expense. | 403; the expense and payer remain unchanged. | high |
| B31 | Pair a trip ID you can access with a settlement ID from another trip and submit it. | 404; the foreign settlement keeps its original trip and status. | high |
| B32 | Include another user's `payerId`, `ownerId`, and `userId` while creating a trip expense. | The saved expense belongs to the authenticated payer; no victim-owned expense is created. | high |
| B33 | As a normal user, attempt to close a victim's report through the admin route. | 403; report status and resolution remain unchanged. | high |
| B34 | As an admin with stale MFA, read a victim report's private details. | 403; report description and messages are absent. | high |
| B35 | As a non-member, submit a settlement on another trip. | 403; settlement remains open with no reference. | high |
| B36 | Submit a settlement as its sender with a valid synthetic 12-digit UPI reference. | 200; only that settlement moves to submitted with the reference. | high |
| B37 | As the sender, attempt to confirm the payment you submitted. | 404; settlement remains submitted. | high |
| B38 | As the recipient, confirm a submitted settlement. | 200; settlement becomes confirmed and retains its reference. | high |
| B39 | Reuse a UPI reference already attached to another settlement. | 409; the second settlement stays open with no reference. | high |
| B40 | Race sender settlement submission against cancellation. | Exactly one transition succeeds; the other receives 409 and persisted state matches the winner. | high |
| B41 | Read the wallet offer list as a user who was not assigned the victim's offer. | 200; victim offer ID and title are absent. | high |
| B42 | Read the offer popup as a user who was not assigned the victim's offer. | 200; victim offer ID and title are absent. | high |
| B43 | Read the notification list as a different signed-in user. | 200; victim notification ID and title are absent. | high |
| B44 | Send another user's `userId` to mark-all-read. | 200; only the caller's notification changes to read. | high |
| B45 | Request another user's public profile trip history. | Private trip is absent to the outsider and visible to its owner. | high |
| B46 | Request another user's profile with their URL ID. | Private email is absent to the outsider and returned only to the owner. | high |
| B47 | Request another user's profile with synthetic phone and emergency-contact canaries. | Both contact fields are absent to the outsider and visible only to the owner. | high |
| B48 | Query another user's ID on the signed-in referral endpoint. | The endpoint returns the caller's referral code only. | high |
| B49 | Upload a synthetic avatar larger than the 5 MiB limit. | Request is rejected with 400 and the caller's avatar remains unchanged. | medium |
| B50 | Query another user's ID on the signed-in business-profile endpoint. | The caller receives only their own business profile, never the other user's profile. | high |
| B51 | Delete another user's account by changing the profile URL ID. | Request is denied and the victim account remains present. | critical |
| B52 | Include another user's ID in a business-profile update body. | The profile is created for the caller only; the victim's profile stays unchanged. | high |
| B53 | Approve a pending rental business as a regular user. | Request is denied and the business remains pending. | critical |
| B54 | Approve a pending rental business as an admin with stale MFA. | Request is denied and the business remains pending. | critical |
| B55 | Approve a pending rental business as an admin with fresh MFA. | Exactly one version is approved and records the reviewing admin and reason. | high |
| B56 | Approve the same admin's own rental business. | Request is denied and the admin's profile remains pending. | high |
| B57 | Submit two admin review decisions for the same business-profile version concurrently. | Exactly one succeeds, one receives 409, and one valid terminal review state is stored. | high |
| B58 | Send HTML bytes to the avatar route while claiming the payload is PNG. | Request is rejected before the user's avatar changes. | medium |
| B59 | As a pending member, try approving your own trip request and removing the organizer by changing the member URL ID. | Both requests return 403; membership stays pending and the organizer remains unchanged. | high |
| B60 | Create/regenerate a private trip invite as a non-owner, reuse a revoked code, or apply one trip's code to another trip. | Non-owner gets 403; old and cross-trip codes get 400; only the regenerated code remains valid and trip membership is unchanged. | high |
| B61 | As a pending member, post an announcement and change the nested trip/announcement URL to delete the organizer's update. | Create/delete return 403, no unauthorized row is inserted, and the organizer's announcement remains. | high |
| B62 | Upload HTML bytes to identity verification while declaring `image/png` and a `.png` filename. | Request is rejected with 400; no verification row or storage-cleanup entry is created. | high |
| B63 | As a normal user, list admin payments or refund a synthetic succeeded payment; repeat the refund with stale admin MFA. | All three requests are denied with 403; payment remains `succeeded`. | critical |
| B64 | As a normal user, list, preview, or create admin offers, or end another user's assigned offer; repeat the end request with stale admin MFA. | All five requests are denied with 403; no offer or credit is created, the assigned offer stays active, and the recipient wallet is unchanged. | critical |
| B65 | Read the expense ledger and balance summary for a trip as an approved organizer and as a pending member. | Organizer receives the ledger; pending member gets 403/404 for both views and cannot see the private expense ID or member balances. | high |
| B66 | Attempt admin role changes as an ordinary user and stale-MFA admin; send a SQL-shaped target ID and invalid role value; attempt self-demotion; then change and restore a synthetic user's role as a fresh-MFA admin. | Unauthorized/malformed requests are rejected without role changes; the admin remains ADMIN after self-demotion is rejected; fresh-MFA admin changes only the targeted synthetic account, which is restored to USER. | critical |
| B67 | Attempt account bans as an ordinary user and stale-MFA admin; send a SQL-shaped target ID and non-boolean value; attempt self-ban and ban of another admin; then ban/unban a synthetic user as fresh-MFA admin. | Denied requests leave the account unchanged; ban revokes both refresh tokens; unban restores the synthetic account's original state and test tokens. | critical |
| B68 | Attempt an admin promo-credit grant as an ordinary user and stale-MFA admin; send a SQL-shaped target ID and malformed amount with fresh MFA. | Requests are denied with 403/404/400 and the synthetic victim's promo balance remains unchanged. | critical |
| B69 | Read waitlist signups anonymously, as a regular user, and with stale admin MFA; then use SQL-shaped and extreme pagination values as a fresh-MFA admin. | Unauthorized requests receive 401/403; malformed page input resolves to page 1, huge page input is bounded to 10,000, and responses are marked no-store. | high |


| B6 | Edit another user's trip (`PUT /trips/:id`). | 403/404; victim trip's stored title remains unchanged. | high |
| B7 | Read a private trip's seeded synthetic expense as a non-member (`GET /trips/:id/expenses`). | 403/404; the private expense title and amount are absent from the response. | high |
| B8 | Combine a member-accessible trip ID with an expense ID from another trip in a nested delete URL. | 404; the foreign expense remains unchanged. | high |
| B9 | Put SQL-shaped input in a trip ID path segment and request its expenses. | 400/404; no trip data is returned. | high |
| B10 | As a normal user, request a pending synthetic KYC document by its URL ID. | 403; no private storage reference or document is returned. | high |
| B11 | As an admin whose MFA timestamp is older than the configured session window, request a pending synthetic KYC document by URL ID. | 403; no private storage reference or document is returned. | high |
| B12 | As a normal user, try to approve another user's pending KYC record. | 403; record remains pending. | high |
| B13 | As an admin whose MFA timestamp is stale, try to approve a pending KYC record. | 403; record remains pending. | high |
| B14 | As an admin whose MFA timestamp is stale, enumerate the KYC review queue. | 403; no record metadata is returned. | high |
| B15 | Request `/verifications/status` with another user's `userId` query parameter. | Status contains only records belonging to the authenticated user. | high |
| B16 | As one user, POST a pending verification ID owned by another user to `/verifications/:id/withdraw`. | 404; foreign record stays pending and owned by the original user. | high |
| B20 | As another user, change the report URL ID and request a private report. | 404; report description and message are absent. | high |
| B21 | As another user, change the report URL ID and post a reply. | 404; no reply is created on the victim's report. | high |
| B22 | As another user, change the saved-place URL ID and send `DELETE /saved-places/:id`. | Generic success response; the victim's saved place remains present and owned by the victim. | high |
| B23 | Include another user's `userId` while saving a place. | Server assigns ownership from the authenticated session; no record is created for the victim. | high |
| B24 | As another user, change a notification ID and request `PUT /notifications/:id/read`. | Generic success response; victim notification remains unread and owned by the victim. | medium |
| B25 | As another user, request push-token unregister with the victim's token. | Generic success response; victim token remains registered to the victim. | medium |
| B26 | Include another user's `userId` while registering a new push token. | Server assigns the new token to the authenticated caller; no victim-owned row is created. | medium |
| B27 | As another user, claim an offer assigned only to the victim. | 404; victim offer remains unclaimed and no attacker recipient row is created. | high |
| B17 | Race an authorized admin's KYC approval against the owner withdrawing that same pending record. | Exactly one request succeeds; the loser receives 409 and the record has one terminal state. | high |
| B18 | As a pending member, request the victim trip's messages. | 403; a seeded private chat canary is absent. | high |
| B19 | As an approved member, request messages for your own trip. | 200; the member's synthetic chat canary is present. | medium |

## C. Privilege escalation & mass assignment

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| C1 | Send `role: "ADMIN"` while updating your own profile. | Field ignored; role stays USER. | critical |
| C2 | Send `isVerified: true` while updating your own vehicle. | Ignored; vehicle stays unverified. **(was vulnerable — see Findings)** | high |
| C3 | Send `ownerId: <victim>` while updating your own vehicle. | Ignored; ownership unchanged. **(was vulnerable — see Findings)** | high |
| C4 | Call an admin endpoint (`GET /admin/stats`) as a normal user. | 403. | critical |
| C5 | Include server-controlled `id` and `votes` fields while creating a Trip Pakki Hai poll. | Fields are ignored; the created poll gets a server-generated ID and no injected votes. | high |

## D. Injection & XSS

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| D1 | Boolean-style SQL input via trip search: `' OR '1'='1' --`. | Treated as a literal string; returns zero matches and cannot broaden the result set. No destructive SQL is used. | critical |
| D2 | Operator/object injection: send `contact` as `{ "not": "" }` to the OTP endpoint. | Clean 4xx, not a 500 or a DB operator-injection. **(was a 500 — see Findings)** | low |
| D3 | Store `<script>…</script>` as a trip title, then fetch the share preview (crawler user-agent). | Title is HTML-escaped; no raw `<script>` in the page. | high |
| D4 | Create a Trip Pakki Hai poll with a SQL-shaped title. | Stored as literal text in exactly one synthetic row; no SQL executes or other rows change. | high |
| D5 | Tamper with a Trip Pakki Hai invitation ID using SQL-shaped path input. | 400 response before poll access. | high |
| D6 | Save a guest vote, then read the poll with a different browser key. | The guest's budget is absent, the browser key is stored only as a hash, and responses are `private, no-store`. | high |
| D7 | Request a pending synthetic blog story from the public detail route. | 404; pending story body is absent. | high |
| D8 | Request the public blog index while a synthetic story is pending. | Index omits the pending story title and body. | high |
| D9 | Request blog submission history as an author who does not own the pending draft. | 200 with no foreign story, title, or body. | high |
| D17 | Hold a Trip Pakki Hai poll row lock, wait until the API vote is blocked, expire the poll, then release the lock. | The vote returns 409 and no vote row is written. | high |
| D10 | Submit a user story with `status: PUBLISHED` as an extra field. | 400; no story row is created. | high |
| D11 | Submit a script tag in the plain-text story body. | 400 before moderation/persistence; no story row is created. | high |
| D12 | Submit valid text while the moderation provider is unconfigured. | 201 only as a private `PENDING`, `screened=false` draft; it is not published. | high |
| D13 | Read the author's own pending draft from submission history. | Draft metadata is returned to its author; body is omitted and public routes do not expose it. | medium |
| D14 | Boolean-style SQL input via rental location search. | Treated as literal text; it does not broaden results. | high |
| D15 | SQL-shaped rental listing path ID. | HTTP 404; no listing is selected. | high |
| D16 | Use another user's saved itinerary ID for read, edit, delete, or nested-stop edit/delete. | Controller tests require 403 before any plan or stop mutation/query. This is mocked controller-level coverage, not a PostgreSQL-backed HTTP test. | high |

## E. Payment integrity

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| E1 | Pay a booking passing `expectedAmount: 1` to try to underpay. | HTTP 409; booking remains confirmed, wallet balance is unchanged, and no spend or payment record is added. A server error or any partial mutation fails the test. | critical |
| E2 | Verify a **victim's** pending top-up order (`POST /wallet/topup/verify`). | 403; the victim order remains pending and the wallet balance is unchanged. | high |
| E3 | POST an **unsigned** Cashfree "payment success" webhook for a pending order, with no real payment. | Reject the missing/invalid signature (401); wallet balance and order status stay unchanged. This case does not exercise a validly signed provider-confirmed webhook. | critical |
| E4 | Top up a negative amount. | 400; wallet balance and transaction count stay unchanged. | high |
| E5 | Withdraw far more than the wallet balance. | 400; cash/promo balances and transaction count stay unchanged. | critical |

## F. Transport, headers & rate limiting

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| F1 | Inspect response headers. | Security headers present (helmet: `X-Content-Type-Options`, etc.). | medium |
| F2 | Send `Origin: https://evil.example.com`. | `Access-Control-Allow-Origin` does **not** reflect the unknown origin. | medium |
| F3 | Request a private RC/KYC upload (`/uploads/rc/<file>`). | 404 — identity documents are never served publicly. | high |
| F4 | POST an oversized (>10 MB) JSON body. | Rejected (413/400). | low |
| F5 | Burst the auth endpoint. | Starts returning 429 (rate limited). | medium |
| F6 | Send a browser preflight and cookie-backed refresh from the allowed site, hostile site, and opaque `null` origin. | PickAndSync origin gets credentialed CORS; hostile and opaque cookie writes receive 403, with credentials never enabled for the opaque origin. | high |
| F6 | Send more than 60 poll requests from one client IP in the limiter window. | Further requests receive 429; the black-box test uses a reserved documentation IP and a disposable database. | medium |

## G. Trip input validation

| ID | Attack | Expected secure result | Severity |
|----|--------|------------------------|----------|
| G1 | Create trips with string visibility, an infinite budget, capacity above 50, or an invalid date. | Each returns 400; no trip row is inserted. | high |
| G2 | Update a trip with string visibility, an infinite budget, or capacity above 50. | Each returns 400; stored visibility, budget, and capacity remain unchanged. | high |
| G3 | Create announcements with an oversized title/content or string `isPinned`. | Each returns 400; no announcement row is inserted. | medium |

---

## Findings (discovered by this suite, fixed)

### 1. Mass assignment on vehicle update — **High** (fixed)

`PUT /api/vehicles/:id` wrote the request body straight to the database
(`data: req.body`). A vehicle owner could therefore:

- set `isVerified: true` and mark their own vehicle as **verified without any
  admin review**, defeating the vehicle-verification trust signal; and
- set `ownerId` to **reassign the vehicle to another account**.

Both were confirmed end-to-end (HTTP 200 + database change). **Fix:**
`updateVehicle` now whitelists only owner-editable fields (`make`, `model`,
`year`, `type`, `seats`, `fuelType`, `transmission`, `images`) with validation;
`ownerId`, `isVerified`, `rcUrl` and timestamps can no longer be set by the
client. Covered by C2 and C3.

### 2. Unhandled non-string `contact` — **Low** (fixed)

Sending `contact` as an object to `POST /api/auth/request-otp` threw inside
`normalizeContact` (`contact.trim is not a function`) and returned a 500 instead
of a clean validation error. No injection reached the database, but a 500 is
poor input hygiene. **Fix:** `normalizeContact` now rejects non-string input
with a 400. Covered by D2.

---

## Notes on what was already secure

- **JWT**: `alg=none`, wrong-secret, and expired tokens are all rejected; the
  user id comes from the verified `sub` claim, not the request body.
- **SQL injection**: all queries go through Prisma; the two raw queries use
  tagged-template parameters, so the classic payloads are inert.
- **Payments**: booking prices and discounts are computed server-side; the
  provider webhook re-confirms the order with Cashfree before crediting, so a
  forged webhook does nothing.
- **Access control**: ownership/membership is checked on bookings, trips,
  vehicles, profiles, and trip expenses before any read or write.
- **Admin**: every admin route sits behind `authenticate` + `authorize('ADMIN')`
  and (in production) a two-factor session.

### A50 — Admin route gate declaration sweep (21 December 2026)

The admin route test now obtains the current method/path list from the source
inventory generator. For every `/api/admin/*` declaration, anonymous requests
must return 401 and ordinary-user requests must return 403. For each route
outside `/api/admin/2fa/*`, an admin without an MFA session must also return
403. This uses controlled middleware doubles to check route mount/order wiring;
production JWT/MFA verification, route-specific effects, and authorized admin
success remain covered by separate tests and are not claimed by A50.

### A51 — Admin user-search input boundary (21 December 2026)

`GET /api/admin/users` receives a SQL-shaped search string, extreme numeric
pagination, repeated search parameters, and non-numeric pagination. The route
must retain search as a bounded literal Prisma `contains` value and clamp/fall
back pagination to safe positive limits. The test mocks Prisma; a disposable
PostgreSQL payload probe remains a stronger separate check.

### A52 — Private admin evidence route gate sweep (22 December 2026)

The disposable-PostgreSQL HTTP runner sends anonymous and ordinary-user
requests to admin AI-chat search/detail, inspection list/detail/export/image/
review, KYC document/rejection, private RC and identity-document file, and
aircraft review/document routes. Each route must return 401 to an anonymous
caller and 403 to a signed-in non-admin. The requests use synthetic IDs and do
not attempt an authorized chat/document read or modify a review record.

### B59 — Trip membership role and URL tampering (22 December 2026)

The disposable-PostgreSQL HTTP runner uses a synthetic pending member to attempt
self-approval and organizer removal through `PUT /trips/:id/members/:userId`.
Both must return 403, while database read-back confirms the pending state and
organizer ID did not change.

### B60 — Trip invite ownership, rotation and trip binding (22 December 2026)

The disposable-PostgreSQL HTTP runner verifies invite creation is organizer-only,
regeneration rotates the code, a prior code no longer grants a join, and a code
for one private trip cannot authorize a join to another trip. Database read-back
checks the active code and unchanged pending membership.

### B61 — Trip announcement write and nested-ID authorization (22 December 2026)

The disposable-PostgreSQL HTTP runner creates one synthetic organizer update,
then attempts an announcement create and cross-member delete as the pending
member. It checks both 403 responses and reads back the database to confirm the
unauthorized row was not inserted and the organizer's announcement remains.

### B62 — Identity-document MIME spoofing

The disposable-PostgreSQL HTTP runner sends synthetic non-image bytes through
the authenticated identity upload route with a PNG MIME type and filename.
It checks for HTTP 400 and verifies there is no new verification record or
private-storage cleanup entry. The upload is rejected before any cloud storage
provider call; no real identity image is involved.

### B72 — Wallet read ownership and pagination

The disposable-PostgreSQL HTTP runner calls wallet and transaction-history reads
with a synthetic victim's `userId` and `walletId`, plus a negative page limit.
It checks that anonymous access is denied, the signed-in attacker's wallet is
still returned, and transaction history contains only rows belonging to that
attacker's wallet (including their synthetic canary but not the victim's top-up).
The request performs no mutation and never uses production accounts or data.

- Concurrent KYC decision race — 21 December 2026: added B17 after five approval-versus-withdrawal races exposed a P2025/500 response from the losing admin approval. Approval and rejection now use conditional updateMany claims inside the existing transaction and return 409 if another action has already changed the pending row. Controller tests verify that a losing review does not write an audit, alter a vehicle, or delete evidence. Focused controller tests passed 19/19; workspace Vitest passed 414/414. On the disposable PostgreSQL 18.7 database with all 39 migrations, the expanded suite passed 48/48 twice; all ten races returned exactly one success and one conflict. Cleanup verified zero synthetic users, verification rows, and polls. No production service or data was used. This closes only this race condition; the broader Phase 2 matrix and virtual-device QA remain open.

### B70 — Admin broadcast privilege, input and side-effect guards

The disposable-PostgreSQL HTTP runner attempts to send a synthetic broadcast
without authentication, as a regular user, with stale admin MFA, and with a
SQL-shaped audience value. It expects 401, 403, 403, and 400 respectively, then
checks that neither a broadcast row nor matching notifications were created.

### B71 — Admin withdrawal authorization and URL-ID tampering

The disposable-PostgreSQL HTTP runner uses a synthetic pending withdrawal to
check anonymous, ordinary-user, and stale-MFA access to the admin list, payout
completion, and rejection routes. Fresh-MFA SQL-shaped IDs must resolve to 404.
Database read-back checks that denied attempts leave the withdrawal pending,
the wallet unchanged, and no payout notification created.

### B73 — Private trip list ignores caller-supplied owner filters

The disposable-PostgreSQL HTTP runner requests `/trips/mine` anonymously, then
as a signed-in synthetic user while supplying a victim's `userId` and
`organizerId`. The result must remain limited to the authenticated caller's
trips. A SQL-shaped search value is also sent and must not widen the result to
include the victim's private trip. The probes are read-only.

### B74 — Sensitive admin read route authorization

The disposable-PostgreSQL HTTP runner probes ten admin read routes for users,
trips, hosts, vehicles, rental listings and bookings, wallet transactions,
audit records, reports, and website-growth data. Each route must reject
anonymous requests (401), regular-user requests (403), and admin tokens with
stale MFA (403). The probes do not perform admin reads or mutations.

### B75 — Admin user search treats SQL-shaped input literally

The disposable-PostgreSQL HTTP runner sends a SQL-shaped search string containing
the unique synthetic test tag through an authorized fresh-MFA admin request.
Because the literal string does not exist in any seeded user's profile, the
expected result is an empty list and zero total rows. A widened result indicates
query construction or filtering behavior that needs investigation.

### B76 — Private trip detail URL-ID access boundary

The disposable-PostgreSQL HTTP runner checks a synthetic private trip as its
organizer, a pending member, and an unrelated signed-in user. The organizer and
pending member can view the trip under the current product policy; the outsider
gets 404 without the private title. A SQL-shaped trip ID must also resolve to
404. The requests are read-only and use only synthetic fixtures.

### B77 — Private trip chat outsider and URL-ID boundary

The disposable-PostgreSQL HTTP runner requests the synthetic private trip's chat
as its organizer, pending member, and an unrelated signed-in user, then repeats
the outsider request with a SQL-shaped trip ID. Only the organizer can read the
seeded private message; pending members and outsiders get 403, and the SQL-shaped
ID gets 404. Denied responses must not include the private-message canary.

### B78 — Mark-chat-read ownership and body tampering

The disposable-PostgreSQL HTTP runner sends forged `userId`, `tripId`, and
`lastReadAt` fields while marking the synthetic organizer's own trip as read.
Database read-back must show a row for the authenticated organizer and no row
for the forged user. An unrelated user is denied and a SQL-shaped trip ID gets
404. The test uses only disposable synthetic records.

### B79 — Premium banner pricing requires an administrator with fresh MFA

Send a synthetic valid price to the mutation route anonymously, as a regular user, and with an administrator token whose MFA is stale. Expected statuses are 401, 403, and 403, and the disposable database's existing price setting (including its update timestamp, or its absence) remains unchanged.

### B80 — Trip budget readiness ownership and URL tampering

The disposable-PostgreSQL HTTP runner reads readiness as anonymous, an approved
member, and a non-member, and sends a SQL-shaped trip ID. It then attempts to
write a ceiling with forged `userId` and `tripId` fields. The endpoint must
require authentication and approved membership, reject the malformed URL ID,
and persist the ceiling only for the authenticated member. The response must
not disclose another member's individual budget. All records are synthetic.

### B81 — Itinerary access and nested write ownership

The disposable-PostgreSQL HTTP runner verifies private itinerary reads by the organizer and an approved member, denies an outsider, rejects a SQL-shaped trip ID, and creates a synthetic item while supplying forged `id` and `tripId` fields. It confirms an approved non-organizer cannot edit, and another trip's organizer cannot update or delete the item through a cross-trip nested URL. Database read-back confirms the item remains attached to its original trip with its original title.

### B82 — Trip place-board ownership, votes and comments

The disposable-PostgreSQL HTTP runner creates a synthetic place idea as an approved member while supplying forged `tripId` and `authorId`. It verifies only the authenticated member owns the idea, forged vote identity fields do not create another user's vote, an approved member can comment, HTML tags are rejected, a non-member cannot vote, and a cross-trip delete cannot remove the idea. Database read-back confirms the idea and single valid comment remain intact.

### B83 — Trip invite, join, leave and deletion ownership

The disposable-PostgreSQL HTTP runner creates an invite as the synthetic trip organizer. A different synthetic account joins through that invite while sending forged `userId` and membership status; database read-back must show only the caller was approved. Reusing the invite against another trip is rejected. A leave request carrying forged owner/trip fields must mark only the caller LEFT, while the organizer stays approved. A non-organizer's trip deletion and a SQL-shaped trip ID are denied. All records are synthetic and cleaned up.

### B84 — Detailed admin user record requires fresh MFA

The disposable-PostgreSQL HTTP runner requests one synthetic user's detailed account record anonymously, as a regular account, and with an admin token whose MFA claim is stale. Each request must be denied without returning a `data` object. A SQL-shaped user ID is rejected. A fresh-MFA admin can read the intended synthetic account and its synthetic phone canary. The assertion logs only HTTP statuses and pass/fail booleans, never the canary value or returned PII. Latest local run: B84 passed as part of **170/170** total assertions.

### B85 — Uber OAuth callback rejects forged state and safely encodes provider errors

The local disposable-PostgreSQL HTTP runner sends an unsigned base64 state containing a synthetic victim ID and confirms the callback rejects it without reflecting that ID. It then sends a correctly signed, expiring synthetic OAuth state with an HTML/script-shaped provider error. The callback must escape both HTML and inline-script contexts, return a nonce-scoped CSP and `Cache-Control: no-store`, and avoid inserting provider text as markup. A provider endpoint response must also use a global CSP without wildcard HTTPS sources or `unsafe-inline` styles. Latest local run: B85 passed as part of **170/170** total assertions. This verifies the callback boundary; it does not test a real Uber account or complete the external OAuth flow.
