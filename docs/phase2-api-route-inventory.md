# API route inventory

Generated from current route declarations in `backend/src/routes`: **251 method/path declarations**.

This inventory is source-derived, not a claim that every endpoint is security-tested. Case IDs identify direct matching probes in [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md); `—` means no endpoint-specific black-box probe is currently mapped. Route-level access labels include inherited admin/router middleware where known. The admin 2FA router mounts before the recent-MFA gate, so each route’s own checks must be reviewed. “Public” still requires review of business-level policy.

| Method | Mounted path | Access boundary | Black-box cases | Source |
|---|---|---|---|---|
| POST | `/api/admin/2fa/backup-codes` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | A23, A24 | `backend/src/routes/adminSecurity.routes.js:159` |
| POST | `/api/admin/2fa/disable` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | A24 | `backend/src/routes/adminSecurity.routes.js:176` |
| POST | `/api/admin/2fa/enable` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | — | `backend/src/routes/adminSecurity.routes.js:59` |
| POST | `/api/admin/2fa/setup` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | — | `backend/src/routes/adminSecurity.routes.js:48` |
| GET | `/api/admin/2fa/status` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | — | `backend/src/routes/adminSecurity.routes.js:35` |
| POST | `/api/admin/2fa/verify` | ADMIN; mounted before recent-MFA middleware; route-specific checks apply | A22 | `backend/src/routes/adminSecurity.routes.js:91` |
| GET | `/api/admin/ai-chats/:id` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/admin.routes.js:102` |
| POST | `/api/admin/ai-chats/search` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/admin.routes.js:79` |
| DELETE | `/api/admin/announcements/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:57` |
| GET | `/api/admin/audit` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/adminOps.routes.js:340` |
| GET | `/api/admin/aviation` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/aviation.routes.js:24` |
| GET | `/api/admin/aviation/:vehicleId/documents/:kind` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/aviation.routes.js:26` |
| PATCH | `/api/admin/aviation/:vehicleId/review` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/aviation.routes.js:25` |
| GET | `/api/admin/blog/posts` | ADMIN + recent MFA (inherited from /api/admin) | A43, A44 | `backend/src/routes/blog.routes.js:84` |
| PATCH | `/api/admin/blog/posts/:id` | ADMIN + recent MFA (inherited from /api/admin) | A45–A48 | `backend/src/routes/blog.routes.js:96` |
| GET | `/api/admin/broadcasts` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:185` |
| POST | `/api/admin/broadcasts` | ADMIN + recent MFA (inherited from /api/admin) | B70 | `backend/src/routes/adminContent.routes.js:156` |
| POST | `/api/admin/broadcasts/preview` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:149` |
| GET | `/api/admin/businesses` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/rentalBusiness.routes.js:27` |
| PATCH | `/api/admin/businesses/:id/review` | ADMIN + recent MFA (inherited from /api/admin) | B53–B57 | `backend/src/routes/rentalBusiness.routes.js:31` |
| GET | `/api/admin/earnings` | ADMIN + recent MFA (inherited from /api/admin) | A25 | `backend/src/routes/adminMoney.routes.js:26` |
| POST | `/api/admin/earnings/:id/hold` | ADMIN + recent MFA (inherited from /api/admin) | A28–A30, A41 | `backend/src/routes/adminMoney.routes.js:79` |
| POST | `/api/admin/earnings/:id/release` | ADMIN + recent MFA (inherited from /api/admin) | A26, A27 | `backend/src/routes/adminMoney.routes.js:67` |
| POST | `/api/admin/earnings/release-due` | ADMIN + recent MFA (inherited from /api/admin) | A31–A34 | `backend/src/routes/adminMoney.routes.js:55` |
| GET | `/api/admin/hosts` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:373` |
| GET | `/api/admin/inspections` | ADMIN + recent MFA (inherited from /api/admin) | A49, A52 | `backend/src/routes/adminInspections.routes.js:10` |
| GET | `/api/admin/inspections/:bookingId` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/adminInspections.routes.js:11` |
| GET | `/api/admin/inspections/:bookingId/export` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/adminInspections.routes.js:13` |
| GET | `/api/admin/inspections/:bookingId/images/:imageId` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/adminInspections.routes.js:12` |
| POST | `/api/admin/inspections/:bookingId/review` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/adminInspections.routes.js:14` |
| DELETE | `/api/admin/messages/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:38` |
| GET | `/api/admin/offers` | ADMIN + recent MFA (inherited from /api/admin) | B64 | `backend/src/routes/adminOffers.routes.js:34` |
| POST | `/api/admin/offers` | ADMIN + recent MFA (inherited from /api/admin) | B64 | `backend/src/routes/adminOffers.routes.js:77` |
| POST | `/api/admin/offers/:id/end` | ADMIN + recent MFA (inherited from /api/admin) | B64 | `backend/src/routes/adminOffers.routes.js:154` |
| POST | `/api/admin/offers/preview` | ADMIN + recent MFA (inherited from /api/admin) | B64 | `backend/src/routes/adminOffers.routes.js:65` |
| GET | `/api/admin/overview` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminOps.routes.js:36` |
| GET | `/api/admin/payments` | ADMIN + recent MFA (inherited from /api/admin) | B63 | `backend/src/routes/admin.routes.js:650` |
| POST | `/api/admin/payments/:id/refund` | ADMIN + recent MFA (inherited from /api/admin) | B63 | `backend/src/routes/admin.routes.js:666` |
| PUT | `/api/admin/pricing/premium-banner` | ADMIN + recent MFA (inherited from /api/admin) | B79 | `backend/src/routes/admin.routes.js:128` |
| GET | `/api/admin/rc-files/:filename` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/admin.routes.js:786` |
| GET | `/api/admin/rentals/bookings` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:572` |
| PATCH | `/api/admin/rentals/bookings/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:593` |
| GET | `/api/admin/rentals/listings` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:524` |
| PATCH | `/api/admin/rentals/listings/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:538` |
| PATCH | `/api/admin/rentals/listings/:id/details` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:70` |
| GET | `/api/admin/reports` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/adminReports.routes.js:16` |
| GET | `/api/admin/reports/:id` | ADMIN + recent MFA (inherited from /api/admin) | B34 | `backend/src/routes/adminReports.routes.js:72` |
| PATCH | `/api/admin/reports/:id` | ADMIN + recent MFA (inherited from /api/admin) | B33 | `backend/src/routes/adminReports.routes.js:140` |
| POST | `/api/admin/reports/:id/messages` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminReports.routes.js:104` |
| GET | `/api/admin/search` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:201` |
| GET | `/api/admin/stats` | ADMIN + recent MFA (inherited from /api/admin) | A10, C4 | `backend/src/routes/admin.routes.js:147` |
| GET | `/api/admin/trips` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:340` |
| DELETE | `/api/admin/trips/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:491` |
| PATCH | `/api/admin/trips/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:415` |
| GET | `/api/admin/trips/:id/chat` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:18` |
| PUT | `/api/admin/trips/:id/members/:userId` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:455` |
| GET | `/api/admin/users` | ADMIN + recent MFA (inherited from /api/admin) | B74, B75 | `backend/src/routes/admin.routes.js:205` |
| DELETE | `/api/admin/users/:id` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:325` |
| POST | `/api/admin/users/:id/2fa/reset` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:278` |
| PUT | `/api/admin/users/:id/ban` | ADMIN + recent MFA (inherited from /api/admin) | B67 | `backend/src/routes/admin.routes.js:276` |
| GET | `/api/admin/users/:id/detail` | ADMIN + recent MFA (inherited from /api/admin) | B84 | `backend/src/routes/adminOps.routes.js:127` |
| POST | `/api/admin/users/:id/promo` | ADMIN + recent MFA (inherited from /api/admin) | B68 | `backend/src/routes/adminOps.routes.js:187` |
| PUT | `/api/admin/users/:id/role` | ADMIN + recent MFA (inherited from /api/admin) | B66 | `backend/src/routes/admin.routes.js:246` |
| GET | `/api/admin/vehicles` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:809` |
| PATCH | `/api/admin/vehicles/:id/images` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/adminContent.routes.js:112` |
| PUT | `/api/admin/vehicles/:id/reject` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:811` |
| PUT | `/api/admin/vehicles/:id/verify` | ADMIN + recent MFA (inherited from /api/admin) | — | `backend/src/routes/admin.routes.js:810` |
| GET | `/api/admin/verification-documents/:id` | ADMIN + recent MFA (inherited from /api/admin) | A52, B10, B11 | `backend/src/routes/admin.routes.js:806` |
| GET | `/api/admin/verification-files/:filename` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/admin.routes.js:793` |
| GET | `/api/admin/verifications` | ADMIN + recent MFA (inherited from /api/admin) | B14 | `backend/src/routes/admin.routes.js:805` |
| PUT | `/api/admin/verifications/:id/approve` | ADMIN + recent MFA (inherited from /api/admin) | B12, B13, B17 | `backend/src/routes/admin.routes.js:807` |
| PUT | `/api/admin/verifications/:id/reject` | ADMIN + recent MFA (inherited from /api/admin) | A52 | `backend/src/routes/admin.routes.js:808` |
| GET | `/api/admin/waitlist` | ADMIN + recent MFA (inherited from /api/admin) | B69 | `backend/src/routes/admin.routes.js:64` |
| GET | `/api/admin/wallet/stuck-topups` | ADMIN + recent MFA (inherited from /api/admin) | A35, A36 | `backend/src/routes/adminMoney.routes.js:95` |
| POST | `/api/admin/wallet/topups/:id/recheck` | ADMIN + recent MFA (inherited from /api/admin) | A37, A38, A42 | `backend/src/routes/adminMoney.routes.js:106` |
| POST | `/api/admin/wallet/topups/recheck-all` | ADMIN + recent MFA (inherited from /api/admin) | A39, A40 | `backend/src/routes/adminMoney.routes.js:116` |
| GET | `/api/admin/wallet/transactions` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/adminOps.routes.js:314` |
| GET | `/api/admin/wallet/withdrawals` | ADMIN + recent MFA (inherited from /api/admin) | B71 | `backend/src/routes/adminOps.routes.js:235` |
| POST | `/api/admin/wallet/withdrawals/:id/complete` | ADMIN + recent MFA (inherited from /api/admin) | B71 | `backend/src/routes/adminOps.routes.js:254` |
| POST | `/api/admin/wallet/withdrawals/:id/reject` | ADMIN + recent MFA (inherited from /api/admin) | B71 | `backend/src/routes/adminOps.routes.js:288` |
| GET | `/api/admin/website-growth` | ADMIN + recent MFA (inherited from /api/admin) | B74 | `backend/src/routes/admin.routes.js:62` |
| POST | `/api/auth/logout` | Signed-in user | A9 | `backend/src/routes/auth.routes.js:10` |
| GET | `/api/auth/me` | Signed-in user | A4, A6 | `backend/src/routes/auth.routes.js:12` |
| POST | `/api/auth/refresh` | Public; verify route-specific policy in source | A8, A9 | `backend/src/routes/auth.routes.js:11` |
| POST | `/api/auth/request-otp` | Public; verify route-specific policy in source | A7, A20, D2, F5 | `backend/src/routes/auth.routes.js:8` |
| POST | `/api/auth/verify-otp` | Public; verify route-specific policy in source | A7, A21, F5 | `backend/src/routes/auth.routes.js:9` |
| GET | `/api/aviation/aircraft` | Public; verify route-specific policy in source | — | `backend/src/routes/aviation.routes.js:10` |
| POST | `/api/aviation/aircraft/:id/inquiries` | Signed-in user | — | `backend/src/routes/aviation.routes.js:15` |
| PUT | `/api/aviation/aircraft/:vehicleId` | Signed-in user | — | `backend/src/routes/aviation.routes.js:16` |
| POST | `/api/aviation/aircraft/:vehicleId/documents/:kind` | Signed-in user | — | `backend/src/routes/aviation.routes.js:17` |
| PATCH | `/api/aviation/aircraft/:vehicleId/publish` | Signed-in user | — | `backend/src/routes/aviation.routes.js:19` |
| POST | `/api/aviation/aircraft/:vehicleId/submit` | Signed-in user | — | `backend/src/routes/aviation.routes.js:18` |
| PATCH | `/api/aviation/inquiries/:id/cancel` | Signed-in user | — | `backend/src/routes/aviation.routes.js:14` |
| PATCH | `/api/aviation/inquiries/:id/respond` | Signed-in user | — | `backend/src/routes/aviation.routes.js:13` |
| GET | `/api/aviation/inquiries/host` | Signed-in user | — | `backend/src/routes/aviation.routes.js:11` |
| GET | `/api/aviation/inquiries/my` | Signed-in user | — | `backend/src/routes/aviation.routes.js:12` |
| GET | `/api/blog/posts` | Public; verify route-specific policy in source | D8 | `backend/src/routes/blog.routes.js:44` |
| GET | `/api/blog/posts/:id` | Public; verify route-specific policy in source | D7, A48 | `backend/src/routes/blog.routes.js:53` |
| GET | `/api/blog/submissions` | Signed-in user | D9, D13 | `backend/src/routes/blog.routes.js:63` |
| POST | `/api/blog/submissions` | Signed-in user | D10–D12 | `backend/src/routes/blog.routes.js:71` |
| POST | `/api/explore/chat` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:39` |
| GET | `/api/explore/chat/:sessionId` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:44` |
| POST | `/api/explore/chat/clear` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:42` |
| GET | `/api/explore/chat/current` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:43` |
| POST | `/api/explore/chat/start` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:41` |
| POST | `/api/explore/chat/trip-draft` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:40` |
| GET | `/api/explore/examples` | Public; verify route-specific policy in source | — | `backend/src/routes/explore.routes.js:35` |
| GET | `/api/explore/planner/meta` | Public; verify route-specific policy in source | — | `backend/src/routes/explore.routes.js:37` |
| GET | `/api/explore/plans` | Signed-in user | A19 | `backend/src/routes/explore.routes.js:46` |
| DELETE | `/api/explore/plans/:id` | Signed-in user | — | `backend/src/routes/explore.routes.js:53` |
| GET | `/api/explore/plans/:id` | Signed-in user | — | `backend/src/routes/explore.routes.js:49` |
| PUT | `/api/explore/plans/:id` | Signed-in user | — | `backend/src/routes/explore.routes.js:50` |
| POST | `/api/explore/plans/:id/regenerate` | Signed-in user | — | `backend/src/routes/explore.routes.js:51` |
| POST | `/api/explore/plans/:id/save` | Signed-in user | — | `backend/src/routes/explore.routes.js:52` |
| DELETE | `/api/explore/plans/:id/stops/:stopId` | Signed-in user | — | `backend/src/routes/explore.routes.js:55` |
| PATCH | `/api/explore/plans/:id/stops/:stopId` | Signed-in user | — | `backend/src/routes/explore.routes.js:54` |
| POST | `/api/explore/plans/generate` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:47` |
| POST | `/api/explore/plans/save-preview` | Signed-in user | — | `backend/src/routes/explore.routes.js:48` |
| POST | `/api/explore/search` | Guest or signed-in user | — | `backend/src/routes/explore.routes.js:38` |
| GET | `/api/explore/status` | Public; verify route-specific policy in source | — | `backend/src/routes/explore.routes.js:36` |
| GET | `/api/notifications` | Signed-in user | A17, B43 | `backend/src/routes/notification.routes.js:10` |
| PUT | `/api/notifications/:id/read` | Signed-in user | B24 | `backend/src/routes/notification.routes.js:29` |
| POST | `/api/notifications/push/register` | Signed-in user | B26 | `backend/src/routes/notification.routes.js:40` |
| POST | `/api/notifications/push/unregister` | Signed-in user | B25 | `backend/src/routes/notification.routes.js:56` |
| PUT | `/api/notifications/read-all` | Signed-in user | B44 | `backend/src/routes/notification.routes.js:20` |
| POST | `/api/offers/:id/claim` | Signed-in user | B27 | `backend/src/routes/offer.routes.js:17` |
| GET | `/api/offers/mine` | Signed-in user | A18, B41 | `backend/src/routes/offer.routes.js:9` |
| GET | `/api/offers/popup` | Signed-in user | B42 | `backend/src/routes/offer.routes.js:13` |
| POST | `/api/payments/create-intent` | Signed-in user | — | `backend/src/routes/payment.routes.js:17` |
| POST | `/api/payments/webhook` | Public; verify route-specific policy in source | — | `backend/src/routes/payment.routes.js:35` |
| POST | `/api/premium-subscriptions/cancel` | Signed-in user | — | `backend/src/routes/premiumSubscription.routes.js:233` |
| POST | `/api/premium-subscriptions/checkout/cashfree` | Signed-in user | — | `backend/src/routes/premiumSubscription.routes.js:141` |
| POST | `/api/premium-subscriptions/confirm/cashfree` | Signed-in user | — | `backend/src/routes/premiumSubscription.routes.js:223` |
| GET | `/api/premium-subscriptions/me` | Signed-in user | — | `backend/src/routes/premiumSubscription.routes.js:106` |
| POST | `/api/premium-subscriptions/return/cashfree` | Public; verify route-specific policy in source | — | `backend/src/routes/premiumSubscription.routes.js:133` |
| POST | `/api/premium-subscriptions/webhook/cashfree` | Public; verify route-specific policy in source | — | `backend/src/routes/premiumSubscription.routes.js:249` |
| GET | `/api/pricing/premium-banner` | Public; verify route-specific policy in source | — | `backend/src/routes/pricing.routes.js:6` |
| POST | `/api/rentals/bookings` | Signed-in user | — | `backend/src/routes/rental.routes.js:31` |
| PATCH | `/api/rentals/bookings/:id/cancel` | Signed-in user | B2 | `backend/src/routes/rental.routes.js:35` |
| POST | `/api/rentals/bookings/:id/claim` | Signed-in user | — | `backend/src/routes/rental.routes.js:51` |
| POST | `/api/rentals/bookings/:id/driver-review` | Signed-in user | — | `backend/src/routes/rental.routes.js:39` |
| GET | `/api/rentals/bookings/:id/inspection` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:46` |
| POST | `/api/rentals/bookings/:id/inspection/checkin` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:44` |
| POST | `/api/rentals/bookings/:id/inspection/checkout` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:45` |
| POST | `/api/rentals/bookings/:id/inspection/confirm` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:49` |
| POST | `/api/rentals/bookings/:id/inspection/dispute` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:50` |
| GET | `/api/rentals/bookings/:id/inspection/export` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:48` |
| GET | `/api/rentals/bookings/:id/inspection/images/:imageId` | Booking inspection access middleware (renter/host/admin; inspect source) | — | `backend/src/routes/rental.routes.js:47` |
| POST | `/api/rentals/bookings/:id/pay` | Signed-in user | B1, E1 | `backend/src/routes/rental.routes.js:38` |
| GET | `/api/rentals/bookings/:id/quote` | Signed-in user | — | `backend/src/routes/rental.routes.js:37` |
| PATCH | `/api/rentals/bookings/:id/respond` | Signed-in user | B3 | `backend/src/routes/rental.routes.js:36` |
| GET | `/api/rentals/bookings/host` | Signed-in user | — | `backend/src/routes/rental.routes.js:33` |
| GET | `/api/rentals/bookings/my` | Signed-in user | A14 | `backend/src/routes/rental.routes.js:32` |
| GET | `/api/rentals/drivers/:userId/reviews` | Public; verify route-specific policy in source | — | `backend/src/routes/rental.routes.js:40` |
| GET | `/api/rentals/earnings/my` | Signed-in user | — | `backend/src/routes/rental.routes.js:34` |
| GET | `/api/rentals/listings` | Public; verify route-specific policy in source | — | `backend/src/routes/rental.routes.js:26` |
| POST | `/api/rentals/listings` | Signed-in user | — | `backend/src/routes/rental.routes.js:25` |
| GET | `/api/rentals/listings/:id` | Public; verify route-specific policy in source | — | `backend/src/routes/rental.routes.js:30` |
| PATCH | `/api/rentals/listings/:id` | Signed-in user | — | `backend/src/routes/rental.routes.js:28` |
| GET | `/api/rentals/listings/host` | Signed-in user | A13 | `backend/src/routes/rental.routes.js:27` |
| GET | `/api/rentals/suggestions` | Guest or signed-in user | — | `backend/src/routes/rental.routes.js:29` |
| POST | `/api/reports` | Signed-in user (router-level authenticate) | — | `backend/src/routes/report.routes.js:92` |
| GET | `/api/reports/:id` | Signed-in user (router-level authenticate) | B20 | `backend/src/routes/report.routes.js:198` |
| POST | `/api/reports/:id/messages` | Signed-in user (router-level authenticate) | B21 | `backend/src/routes/report.routes.js:209` |
| POST | `/api/reports/evidence` | Signed-in user (router-level authenticate) | — | `backend/src/routes/report.routes.js:40` |
| GET | `/api/reports/evidence/:file` | Signed-in user (router-level authenticate) | — | `backend/src/routes/report.routes.js:46` |
| GET | `/api/reports/mine` | Signed-in user (router-level authenticate) | A12 | `backend/src/routes/report.routes.js:175` |
| GET | `/api/reports/options` | Signed-in user (router-level authenticate) | — | `backend/src/routes/report.routes.js:57` |
| POST | `/api/rides/auth/otp/send` | Signed-in user | — | `backend/src/routes/ride.routes.js:31` |
| POST | `/api/rides/auth/otp/verify` | Signed-in user | — | `backend/src/routes/ride.routes.js:32` |
| GET | `/api/rides/auth/uber/callback` | Public; verify route-specific policy in source | B85 | `backend/src/routes/ride.routes.js:30` |
| POST | `/api/rides/book` | Signed-in user | — | `backend/src/routes/ride.routes.js:22` |
| GET | `/api/rides/compare` | Signed-in user | — | `backend/src/routes/ride.routes.js:21` |
| POST | `/api/rides/link-account` | Signed-in user | — | `backend/src/routes/ride.routes.js:27` |
| GET | `/api/rides/linked-accounts` | Signed-in user | — | `backend/src/routes/ride.routes.js:26` |
| GET | `/api/rides/my` | Signed-in user | — | `backend/src/routes/ride.routes.js:23` |
| GET | `/api/rides/providers` | Public; verify route-specific policy in source | — | `backend/src/routes/ride.routes.js:19` |
| GET | `/api/rides/uber/setup` | Public; verify route-specific policy in source | — | `backend/src/routes/ride.routes.js:20` |
| GET | `/api/saved-places` | Signed-in user (router-level authenticate) | A16 | `backend/src/routes/savedPlace.routes.js:9` |
| POST | `/api/saved-places` | Signed-in user (router-level authenticate) | B23 | `backend/src/routes/savedPlace.routes.js:10` |
| DELETE | `/api/saved-places/:id` | Signed-in user (router-level authenticate) | B22 | `backend/src/routes/savedPlace.routes.js:11` |
| GET | `/api/trips` | Guest or signed-in user | — | `backend/src/routes/trip.routes.js:18` |
| POST | `/api/trips` | Signed-in user | — | `backend/src/routes/trip.routes.js:26` |
| DELETE | `/api/trips/:id` | Signed-in user | B83 | `backend/src/routes/trip.routes.js:28` |
| GET | `/api/trips/:id` | Guest or signed-in user | B76 | `backend/src/routes/trip.routes.js:25` |
| PUT | `/api/trips/:id` | Signed-in user | B6 | `backend/src/routes/trip.routes.js:27` |
| POST | `/api/trips/:id/announcements` | Signed-in user | B61 | `backend/src/routes/trip.routes.js:35` |
| DELETE | `/api/trips/:id/announcements/:announcementId` | Signed-in user | B61 | `backend/src/routes/trip.routes.js:36` |
| GET | `/api/trips/:id/budget-readiness` | Signed-in user | B80 | `backend/src/routes/trip.routes.js:30` |
| PUT | `/api/trips/:id/budget-readiness` | Signed-in user | B80 | `backend/src/routes/trip.routes.js:31` |
| GET | `/api/trips/:id/car-suggestions` | Guest or signed-in user | — | `backend/src/routes/trip.routes.js:22` |
| GET | `/api/trips/:id/expenses` | Signed-in user | A15, B7, B9 | `backend/src/routes/expense.routes.js:54` |
| POST | `/api/trips/:id/expenses` | Signed-in user | B32 | `backend/src/routes/expense.routes.js:106` |
| DELETE | `/api/trips/:id/expenses/:expenseId` | Signed-in user | B8, B30 | `backend/src/routes/expense.routes.js:149` |
| GET | `/api/trips/:id/expenses/balances` | Signed-in user | B65 | `backend/src/routes/expense.routes.js:98` |
| GET | `/api/trips/:id/expenses/ledger` | Signed-in user | B65 | `backend/src/routes/expense.routes.js:93` |
| POST | `/api/trips/:id/expenses/settlements` | Signed-in user | — | `backend/src/routes/expense.routes.js:183` |
| PATCH | `/api/trips/:id/expenses/settlements/:settlementId` | Signed-in user | B31, B35–B40 | `backend/src/routes/expense.routes.js:230` |
| PUT | `/api/trips/:id/expenses/upi` | Signed-in user | — | `backend/src/routes/expense.routes.js:162` |
| POST | `/api/trips/:id/invite` | Signed-in user | B60 | `backend/src/routes/trip.routes.js:32` |
| GET | `/api/trips/:id/itinerary` | Guest or signed-in user | B81 | `backend/src/routes/itinerary.routes.js:67` |
| POST | `/api/trips/:id/itinerary` | Signed-in user | B81 | `backend/src/routes/itinerary.routes.js:90` |
| DELETE | `/api/trips/:id/itinerary/:itemId` | Signed-in user | B81 | `backend/src/routes/itinerary.routes.js:112` |
| PUT | `/api/trips/:id/itinerary/:itemId` | Signed-in user | B81 | `backend/src/routes/itinerary.routes.js:100` |
| POST | `/api/trips/:id/join` | Signed-in user | B83 | `backend/src/routes/trip.routes.js:29` |
| POST | `/api/trips/:id/leave` | Signed-in user | B83 | `backend/src/routes/trip.routes.js:33` |
| PUT | `/api/trips/:id/members/:userId` | Signed-in user | B59 | `backend/src/routes/trip.routes.js:34` |
| GET | `/api/trips/:id/messages` | Signed-in user | B18, B19, B77 | `backend/src/routes/trip.routes.js:23` |
| POST | `/api/trips/:id/messages/read` | Signed-in user | B78 | `backend/src/routes/trip.routes.js:24` |
| GET | `/api/trips/:id/place-ideas` | Guest or signed-in user | B82 | `backend/src/routes/itinerary.routes.js:81` |
| POST | `/api/trips/:id/place-ideas` | Signed-in user | B82 | `backend/src/routes/itinerary.routes.js:82` |
| DELETE | `/api/trips/:id/place-ideas/:ideaId` | Signed-in user | B82 | `backend/src/routes/itinerary.routes.js:83` |
| POST | `/api/trips/:id/place-ideas/:ideaId/comments` | Signed-in user | B82 | `backend/src/routes/itinerary.routes.js:85` |
| PUT | `/api/trips/:id/place-ideas/:ideaId/vote` | Signed-in user | B82 | `backend/src/routes/itinerary.routes.js:84` |
| GET | `/api/trips/:id/saved-media` | Signed-in user | — | `backend/src/routes/itinerary.routes.js:86` |
| POST | `/api/trips/:id/saved-media/import` | Signed-in user | — | `backend/src/routes/itinerary.routes.js:87` |
| GET | `/api/trips/chat-unread` | Signed-in user | — | `backend/src/routes/trip.routes.js:21` |
| GET | `/api/trips/cover-suggestions` | Signed-in user | — | `backend/src/routes/trip.routes.js:20` |
| GET | `/api/trips/mine` | Signed-in user | B73 | `backend/src/routes/trip.routes.js:19` |
| POST | `/api/trips/polls` | Public; verify route-specific policy in source | P1, P2 | `backend/src/routes/tripPoll.routes.js:93` |
| POST | `/api/trips/polls/:id` | Guest or signed-in user | D4, D5, D6, P1 | `backend/src/routes/tripPoll.routes.js:98` |
| DELETE | `/api/users/:id` | Signed-in user; admin accounts require recent MFA | B51 | `backend/src/routes/user.routes.js:19` |
| GET | `/api/users/:id` | Guest or signed-in user | B46, B47 | `backend/src/routes/user.routes.js:16` |
| PUT | `/api/users/:id` | Signed-in user; admin accounts require recent MFA | B4, C1 | `backend/src/routes/user.routes.js:18` |
| GET | `/api/users/:id/trips` | Guest or signed-in user | B45 | `backend/src/routes/user.routes.js:17` |
| POST | `/api/users/avatar` | Signed-in user | B49, B58 | `backend/src/routes/user.routes.js:14` |
| GET | `/api/users/me/business` | Signed-in user (mounted with authenticate) | B50 | `backend/src/routes/rentalBusiness.routes.js:10` |
| PUT | `/api/users/me/business` | Signed-in user (mounted with authenticate) | B52 | `backend/src/routes/rentalBusiness.routes.js:14` |
| GET | `/api/users/me/referral` | Signed-in user | B48 | `backend/src/routes/user.routes.js:15` |
| POST | `/api/vehicles` | Signed-in user | — | `backend/src/routes/vehicle.routes.js:18` |
| DELETE | `/api/vehicles/:id` | Signed-in user | B29 | `backend/src/routes/vehicle.routes.js:22` |
| GET | `/api/vehicles/:id` | Signed-in user | B28 | `backend/src/routes/vehicle.routes.js:20` |
| PUT | `/api/vehicles/:id` | Signed-in user | B5, C2, C3 | `backend/src/routes/vehicle.routes.js:21` |
| GET | `/api/vehicles/my` | Signed-in user | — | `backend/src/routes/vehicle.routes.js:19` |
| POST | `/api/vehicles/upload-image` | Signed-in user | — | `backend/src/routes/vehicle.routes.js:17` |
| POST | `/api/verifications/:id/withdraw` | Signed-in user | B16, B17 | `backend/src/routes/verification.routes.js:21` |
| POST | `/api/verifications/policies/accept` | Signed-in user | — | `backend/src/routes/verification.routes.js:23` |
| GET | `/api/verifications/policies/status` | Signed-in user | — | `backend/src/routes/verification.routes.js:22` |
| POST | `/api/verifications/rc/upload` | Signed-in user | — | `backend/src/routes/verification.routes.js:19` |
| GET | `/api/verifications/status` | Signed-in user | A11, B15 | `backend/src/routes/verification.routes.js:20` |
| POST | `/api/verifications/submit` | Signed-in user | B62 | `backend/src/routes/verification.routes.js:18` |
| POST | `/api/waitlist` | Public; verify route-specific policy in source | — | `backend/src/routes/waitlist.routes.js:6` |
| GET | `/api/wallet` | Signed-in user | B72 | `backend/src/routes/wallet.routes.js:14` |
| POST | `/api/wallet/topup` | Signed-in user | E4 | `backend/src/routes/wallet.routes.js:16` |
| POST | `/api/wallet/topup/verify` | Signed-in user | E2 | `backend/src/routes/wallet.routes.js:17` |
| GET | `/api/wallet/transactions` | Signed-in user | B72 | `backend/src/routes/wallet.routes.js:15` |
| POST | `/api/wallet/webhook/cashfree` | Public; verify route-specific policy in source | E3 | `backend/src/routes/wallet.routes.js:19` |
| POST | `/api/wallet/withdraw` | Signed-in user | E5 | `backend/src/routes/wallet.routes.js:18` |
| POST | `/api/website-growth` | Public; verify route-specific policy in source | — | `backend/src/routes/websiteGrowth.routes.js:8` |
| GET | `/health/ready` | Public; verify route-specific policy in source | — | `backend/src/routes/health.routes.js:6` |
| GET | `/share/trips/:id` | Public; verify route-specific policy in source | D3 | `backend/src/routes/share.routes.js:62` |

Regenerate after route changes with `node security-tests/generate-api-route-inventory.mjs --write=docs/phase2-api-route-inventory.md`.
