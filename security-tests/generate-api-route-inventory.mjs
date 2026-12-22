import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesDir = path.join(root, 'backend', 'src', 'routes');
const mountByRouter = new Map([
    ['healthRouter', '/health'],
    ['authRouter', '/api/auth'],
    ['userRouter', '/api/users'],
    ['tripRouter', '/api/trips'],
    ['itineraryRouter', '/api/trips'],
    ['expenseRouter', '/api/trips'],
    ['tripPollRouter', '/api/trips/polls'],
    ['notificationRouter', '/api/notifications'],
    ['paymentRouter', '/api/payments'],
    ['adminRouter', '/api/admin'],
    ['adminContentRouter', '/api/admin'],
    ['adminInspectionsRouter', '/api/admin'],
    ['adminMoneyRouter', '/api/admin'],
    ['adminOffersRouter', '/api/admin'],
    ['adminOpsRouter', '/api/admin'],
    ['adminReportsRouter', '/api/admin'],
    ['adminSecurityRouter', '/api/admin/2fa'],
    ['vehicleRouter', '/api/vehicles'],
    ['rentalRouter', '/api/rentals'],
    ['rideRouter', '/api/rides'],
    ['verificationRouter', '/api/verifications'],
    ['exploreRouter', '/api/explore'],
    ['walletRouter', '/api/wallet'],
    ['reportRouter', '/api/reports'],
    ['offerRouter', '/api/offers'],
    ['aviationRouter', '/api/aviation'],
    ['aviationAdminRouter', '/api/admin'],
    ['pricingRouter', '/api/pricing'],
    ['premiumSubscriptionRouter', '/api/premium-subscriptions'],
    ['savedPlaceRouter', '/api/saved-places'],
    ['waitlistRouter', '/api/waitlist'],
    ['shareRouter', '/share'],
    ['businessRouter', '/api/users/me/business'],
    ['adminBusinessRouter', '/api/admin'],
    ['blogRouter', '/api/blog'],
    ['adminBlogRouter', '/api/admin'],
    ['websiteGrowthRouter', '/api/website-growth'],
]);

const adminRouters = new Set([
    'adminRouter', 'adminContentRouter', 'adminInspectionsRouter', 'adminMoneyRouter',
    'adminOffersRouter', 'adminOpsRouter', 'adminReportsRouter', 'aviationAdminRouter',
    'adminBusinessRouter', 'adminBlogRouter',
]);
const exactCases = new Map([
    ['POST /api/auth/request-otp', 'A7, A20, D2, F5'],
    ['POST /api/auth/verify-otp', 'A7, A21, F5'],
    ['POST /api/auth/refresh', 'A8, A9'],
    ['POST /api/auth/logout', 'A9'],
    ['GET /api/auth/me', 'A4, A6'],
    ['POST /api/admin/2fa/verify', 'A22'],
    ['POST /api/admin/2fa/backup-codes', 'A23, A24'],
    ['POST /api/admin/2fa/disable', 'A24'],
    ['POST /api/admin/ai-chats/search', 'A52'],
    ['GET /api/admin/ai-chats/:id', 'A52'],
    ['GET /api/admin/aviation', 'A52'],
    ['PATCH /api/admin/aviation/:vehicleId/review', 'A52'],
    ['GET /api/admin/aviation/:vehicleId/documents/:kind', 'A52'],
    ['GET /api/admin/inspections', 'A49, A52'],
    ['GET /api/admin/inspections/:bookingId', 'A52'],
    ['GET /api/admin/inspections/:bookingId/images/:imageId', 'A52'],
    ['GET /api/admin/inspections/:bookingId/export', 'A52'],
    ['POST /api/admin/inspections/:bookingId/review', 'A52'],
    ['GET /api/admin/rc-files/:filename', 'A52'],
    ['GET /api/admin/verification-files/:filename', 'A52'],
    ['PUT /api/admin/verifications/:id/reject', 'A52'],
    ['GET /api/admin/earnings', 'A25'],
    ['POST /api/admin/earnings/release-due', 'A31–A34'],
    ['POST /api/admin/earnings/:id/release', 'A26, A27'],
    ['POST /api/admin/earnings/:id/hold', 'A28–A30, A41'],
    ['GET /api/admin/payments', 'B63'],
    ['POST /api/admin/payments/:id/refund', 'B63'],
    ['PUT /api/admin/users/:id/role', 'B66'],
    ['PUT /api/admin/users/:id/ban', 'B67'],
    ['POST /api/admin/users/:id/promo', 'B68'],
    ['GET /api/admin/waitlist', 'B69'],
    ['POST /api/admin/broadcasts', 'B70'],
    ['GET /api/admin/wallet/withdrawals', 'B71'],
    ['POST /api/admin/wallet/withdrawals/:id/complete', 'B71'],
    ['POST /api/admin/wallet/withdrawals/:id/reject', 'B71'],
    ['GET /api/wallet', 'B72'],
    ['GET /api/wallet/transactions', 'B72'],
    ['GET /api/trips/mine', 'B73'],
    ['GET /api/trips/:id', 'B76'],
    ['GET /api/trips/:id/budget-readiness', 'B80'],
    ['PUT /api/trips/:id/budget-readiness', 'B80'],
    ['GET /api/trips/:id/itinerary', 'B81'],
    ['POST /api/trips/:id/itinerary', 'B81'],
    ['PUT /api/trips/:id/itinerary/:itemId', 'B81'],
    ['DELETE /api/trips/:id/itinerary/:itemId', 'B81'],
    ['GET /api/trips/:id/place-ideas', 'B82'],
    ['POST /api/trips/:id/place-ideas', 'B82'],
    ['DELETE /api/trips/:id/place-ideas/:ideaId', 'B82'],
    ['POST /api/trips/:id/place-ideas/:ideaId/comments', 'B82'],
    ['PUT /api/trips/:id/place-ideas/:ideaId/vote', 'B82'],
    ['DELETE /api/trips/:id', 'B83'],
    ['POST /api/trips/:id/invite', 'B83'],
    ['POST /api/trips/:id/join', 'B83'],
    ['POST /api/trips/:id/leave', 'B83'],
    ['POST /api/trips/polls', 'C5, D4'],
    ['POST /api/trips/polls/:id', 'D5, D17, F6'],
    ['GET /api/trips/:id/messages', 'B18, B19, B77'],
    ['POST /api/trips/:id/messages/read', 'B78'],
    ['GET /api/admin/users', 'B74, B75'],
    ['GET /api/admin/users/:id/detail', 'B84'],
    ['GET /api/rides/auth/uber/callback', 'B85'],
    ['PUT /api/admin/pricing/premium-banner', 'B79'],
    ['GET /api/admin/trips', 'B74'],
    ['GET /api/admin/hosts', 'B74'],
    ['GET /api/admin/vehicles', 'B74'],
    ['GET /api/admin/rentals/listings', 'B74'],
    ['GET /api/admin/rentals/bookings', 'B74'],
    ['GET /api/admin/wallet/transactions', 'B74'],
    ['GET /api/admin/audit', 'B74'],
    ['GET /api/admin/reports', 'B74'],
    ['GET /api/admin/website-growth', 'B74'],
    ['GET /api/admin/offers', 'B64'],
    ['POST /api/admin/offers/preview', 'B64'],
    ['POST /api/admin/offers', 'B64'],
    ['POST /api/admin/offers/:id/end', 'B64'],
    ['GET /api/admin/wallet/stuck-topups', 'A35, A36'],
    ['POST /api/admin/wallet/topups/:id/recheck', 'A37, A38, A42'],
    ['POST /api/admin/wallet/topups/recheck-all', 'A39, A40'],
    ['GET /api/admin/stats', 'A10, C4'],
    ['GET /api/admin/blog/posts', 'A43, A44'],
    ['PATCH /api/admin/blog/posts/:id', 'A45–A48'],
    ['GET /api/verifications/status', 'A11, B15'],
    ['POST /api/verifications/:id/withdraw', 'B16, B17'],
    ['POST /api/verifications/submit', 'B62'],
    ['GET /api/admin/verifications', 'B14'],
    ['GET /api/admin/verification-documents/:id', 'A52, B10, B11'],
    ['PUT /api/admin/verifications/:id/approve', 'B12, B13, B17'],
    ['GET /api/reports/mine', 'A12'],
    ['GET /api/blog/posts', 'D8'],
    ['GET /api/blog/posts/:id', 'D7, A48'],
    ['GET /api/blog/submissions', 'D9, D13'],
    ['POST /api/blog/submissions', 'D10–D12'],
    ['GET /api/reports/:id', 'B20'],
    ['POST /api/reports/:id/messages', 'B21'],
    ['GET /api/admin/reports/:id', 'B34'],
    ['PATCH /api/admin/reports/:id', 'B33'],
    ['GET /api/rentals/listings/host', 'A13'],
    ['GET /api/rentals/bookings/my', 'A14'],
    ['POST /api/rentals/bookings/:id/pay', 'B1, E1'],
    ['PATCH /api/rentals/bookings/:id/cancel', 'B2'],
    ['PATCH /api/rentals/bookings/:id/respond', 'B3'],
    ['GET /api/trips/:id/expenses', 'A15, B7, B9'],
    ['DELETE /api/trips/:id/expenses/:expenseId', 'B8, B30'],
    ['POST /api/trips/:id/expenses', 'B32'],
    ['PATCH /api/trips/:id/expenses/settlements/:settlementId', 'B31, B35–B40'],
    ['GET /api/saved-places', 'A16'],
    ['POST /api/saved-places', 'B23'],
    ['DELETE /api/saved-places/:id', 'B22'],
    ['GET /api/notifications', 'A17, B43'],
    ['PUT /api/notifications/read-all', 'B44'],
    ['PUT /api/notifications/:id/read', 'B24'],
    ['POST /api/notifications/push/register', 'B26'],
    ['POST /api/notifications/push/unregister', 'B25'],
    ['GET /api/offers/mine', 'A18, B41'],
    ['GET /api/offers/popup', 'B42'],
    ['POST /api/offers/:id/claim', 'B27'],
    ['GET /api/explore/plans', 'A19'],
    ['PUT /api/users/:id', 'B4, C1'],
    ['GET /api/users/:id', 'B46, B47'],
    ['GET /api/users/:id/trips', 'B45'],
    ['DELETE /api/users/:id', 'B51'],
    ['GET /api/users/me/referral', 'B48'],
    ['GET /api/users/me/business', 'B50'],
    ['PUT /api/users/me/business', 'B52'],
    ['PATCH /api/admin/businesses/:id/review', 'B53–B57'],
    ['POST /api/users/avatar', 'B49, B58'],
    ['PUT /api/vehicles/:id', 'B5, C2, C3'],
    ['GET /api/vehicles/:id', 'B28'],
    ['DELETE /api/vehicles/:id', 'B29'],
    ['PUT /api/trips/:id', 'B6'],
    ['POST /api/trips/:id/announcements', 'B61'],
    ['DELETE /api/trips/:id/announcements/:announcementId', 'B61'],
    ['GET /api/trips/:id/expenses/ledger', 'B65'],
    ['GET /api/trips/:id/expenses/balances', 'B65'],
    ['POST /api/trips/:id/invite', 'B60'],
    ['PUT /api/trips/:id/members/:userId', 'B59'],
    ['POST /api/trips/polls', 'P1, P2'],
    ['POST /api/trips/polls/:id', 'D4, D5, D6, P1'],
    ['GET /share/trips/:id', 'D3'],
    ['POST /api/wallet/topup/verify', 'E2'],
    ['POST /api/wallet/webhook/cashfree', 'E3'],
    ['POST /api/wallet/topup', 'E4'],
    ['POST /api/wallet/withdraw', 'E5'],
]);

function routeAccess(router, routeHeader, moduleSource) {
    if (router === 'adminSecurityRouter') return 'ADMIN; mounted before recent-MFA middleware; route-specific checks apply';
    if (adminRouters.has(router)) return 'ADMIN + recent MFA (inherited from /api/admin)';
    if (router === 'reportRouter' || router === 'savedPlaceRouter') return 'Signed-in user (router-level authenticate)';
    if (router === 'businessRouter') return 'Signed-in user (mounted with authenticate)';
    if (/\.use\(\s*authenticate\s*\)/.test(moduleSource)) return 'Signed-in user (router-level authenticate)';
    if (/optionalAuth/.test(routeHeader)) return 'Guest or signed-in user';
    if (/authenticate/.test(routeHeader)) return /requireAdminMfaForAdmin/.test(routeHeader)
        ? 'Signed-in user; admin accounts require recent MFA'
        : 'Signed-in user';
    if (/inspectionAccess/.test(routeHeader)) return 'Booking inspection access middleware (renter/host/admin; inspect source)';
    return 'Public; verify route-specific policy in source';
}

const entries = [];
const unmatched = new Set();
const files = fs.readdirSync(routesDir).filter((name) => name.endsWith('.routes.js')).sort();
const routePattern = /\b([A-Za-z_$][\w$]*)\.(get|post|put|patch|delete)\(\s*(['"])([^'"]+)\3/g;

for (const file of files) {
    const fullPath = path.join(routesDir, file);
    const source = fs.readFileSync(fullPath, 'utf8');
    let match;
    while ((match = routePattern.exec(source))) {
        const [, router, method, , localPath] = match;
        const mount = mountByRouter.get(router);
        if (!mount) {
            // The pattern also sees Express request/application helpers such as
            // req.get('header') and req.app.get('io'); neither declares routes.
            if (router === 'req' || router === 'app') continue;
            unmatched.add(`${file}: ${router}`);
            continue;
        }
        const route = `${mount.replace(/\/$/, '')}/${localPath.replace(/^\/+/, '')}`.replace(/\/$/, '') || '/';
        const sourceLine = source.slice(0, match.index).split('\n').length;
        const lineEnd = source.indexOf('\n', match.index);
        const routeHeader = source.slice(match.index, lineEnd < 0 ? source.length : lineEnd);
        const verb = method.toUpperCase();
        entries.push({
            method: verb,
            route,
            access: routeAccess(router, routeHeader, source),
            cases: exactCases.get(`${verb} ${route}`) || '—',
            source: `backend/src/routes/${file}:${sourceLine}`,
        });
    }
}

if (unmatched.size) throw new Error(`Add mount mappings for: ${[...unmatched].join(', ')}`);

entries.sort((a, b) => a.route.localeCompare(b.route) || a.method.localeCompare(b.method) || a.source.localeCompare(b.source));
const lines = [
    '# API route inventory',
    '',
    `Generated from current route declarations in \`backend/src/routes\`: **${entries.length} method/path declarations**.`,
    '',
    'This inventory is source-derived, not a claim that every endpoint is security-tested. Case IDs identify direct matching probes in [`SECURITY_TEST_CASES.md`](./SECURITY_TEST_CASES.md); `—` means no endpoint-specific black-box probe is currently mapped. Route-level access labels include inherited admin/router middleware where known. The admin 2FA router mounts before the recent-MFA gate, so each route’s own checks must be reviewed. “Public” still requires review of business-level policy.',
    '',
    '| Method | Mounted path | Access boundary | Black-box cases | Source |',
    '|---|---|---|---|---|',
    ...entries.map(({ method, route, access, cases, source }) => `| ${method} | \`${route}\` | ${access} | ${cases} | \`${source}\` |`),
    '',
    'Regenerate after route changes with `node security-tests/generate-api-route-inventory.mjs --write=docs/phase2-api-route-inventory.md`.',
    '',
];
const output = lines.join('\n');
const writeArg = process.argv.find((arg) => arg.startsWith('--write='));
if (writeArg) {
    const outputPath = path.resolve(root, writeArg.slice('--write='.length));
    fs.writeFileSync(outputPath, output, 'utf8');
} else {
    process.stdout.write(output);
}
