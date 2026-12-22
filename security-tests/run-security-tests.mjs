/**
 * PickAndSync API security test suite.
 *
 * Fires real attacks (auth bypass, IDOR/BOLA, privilege escalation, mass
 * assignment, SQL/object injection, stored XSS, payment tampering, forged
 * webhooks, rate limiting, CORS, headers) at a RUNNING API and reports, for
 * each case, whether the server behaved securely.
 *
 * SAFETY: run only against a local/staging server with a throwaway database.
 * It writes test users and fixtures and (by default) deletes them afterwards.
 * Never point it at production — attack payloads and rate-limit floods would
 * pollute real data.
 *
 *   SEC_BASE=http://localhost:5077 \
 *   DATABASE_URL=postgres://... \
 *   JWT_SECRET=<the server's JWT_SECRET> \
 *   node security-tests/run-security-tests.mjs
 *
 * Exits 0 only when every case passes, 1 otherwise (CI gate).
 * Requires @prisma/client (generated) and jsonwebtoken — both already backend deps.
 */
import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { currentStep, generateTotpSecret, totpAt } from '../backend/src/utils/totp.js';
import { seal } from '../backend/src/utils/secretBox.js';
import { hasValidSeededAuth, sharePreviewEscapesPayload, walletBalanceUnchanged, writePreservedField } from './securityAssertions.mjs';
import { createUberOAuthState } from '../backend/src/utils/uberOAuthState.js';

const BASE = (process.env.SEC_BASE || 'http://localhost:5077').replace(/\/$/, '');
const API = `${BASE}/api`;
const JWT_SECRET = process.env.JWT_SECRET;
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET;
const KEEP = process.env.SEC_KEEP === '1';

if (!JWT_SECRET || !JWT_REFRESH_SECRET) { console.error('Set both JWT_SECRET and JWT_REFRESH_SECRET to the local test server values.'); process.exit(2); }
if (/pickandsync\.com|api\.pickandsync/.test(BASE)) { console.error('Refusing to run against production.'); process.exit(2); }

const prisma = new PrismaClient();
const runStartedAt = new Date();
const tag = `sectest_${Date.now()}`;
const testClientIpOctet = Math.floor(Math.random() * 254) + 1;
const testClientIp = `198.51.100.${testClientIpOctet}`;
const walletPaymentTestIp = `198.51.100.${(testClientIpOctet % 254) + 1}`;
const randomTestIpv6 = () => `2001:db8:${Array.from({ length: 6 }, () => randomBytes(2).toString('hex')).join(':')}`;
const sign = (userId, opts = {}) => jwt.sign({ sub: userId, ...opts.claims }, JWT_SECRET, { expiresIn: opts.expiresIn || '15m' });
const day = 86400000;
const seededUserIds = [];
const createdPollIds = [];
const createdOfferIds = [];

const results = [];
const check = ({ id, name, category, severity, pass, detail }) => {
  results.push({ id, name, category, severity, pass: !!pass, detail });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${id} ${name}${pass ? '' : `  -> ${detail || ''}`}`);
};

async function http(method, path, { token, body, headers = {}, origin, clientIp } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = h['Content-Type'] || 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  if (origin) h.Origin = origin;
  // Give independent security assertions separate limiter buckets. Tests that
  // exercise throttling or same-client behavior pass a stable clientIp.
  h['X-Forwarded-For'] = clientIp || randomTestIpv6();
  const res = await fetch(`${API}${path}`, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)) }).catch((e) => ({ status: 0, _err: e }));
  if (res.status === 0) return res;
  let json = null; const text = await res.text();
  try { json = JSON.parse(text); } catch { json = null; }
  return { status: res.status, json, text, headers: res.headers };
}

// ---- fixtures -------------------------------------------------------------
async function makeUser({ key, role = 'USER', verified = false, banned = false, balance = 0, promo = 0 }) {
  const user = await prisma.user.create({
    data: {
      email: `${key}.${tag}@sectest.local`, name: `${key} user`, role,
      isBanned: banned, banReason: banned ? 'Seeded banned account' : null,
      referralCode: `${key.slice(0, 3).toUpperCase()}${Date.now().toString().slice(-6)}`,
    },
  });
  seededUserIds.push(user.id);
  await prisma.wallet.create({ data: { userId: user.id, balance, promoBalance: promo } });
  if (verified) {
    for (const documentType of ['DL', 'AADHAAR']) await prisma.verification.create({ data: { userId: user.id, documentType, status: 'VERIFIED', verifiedAt: new Date() } });
    for (const policyType of ['RENTAL_TERMS', 'LISTING_TERMS']) await prisma.policyAcceptance.create({ data: { userId: user.id, policyType, policyVersion: '1.0' } });
  }
  return user;
}

async function makeVehicleAndListing(owner, plate) {
  const vehicle = await prisma.vehicle.create({ data: { ownerId: owner.id, make: 'Test', model: 'Car', year: 2023, type: 'CAR', licensePlate: `${plate}${Date.now().toString().slice(-5)}`, seats: 5, fuelType: 'Petrol', transmission: 'Manual', images: [], isVerified: false } });
  const listing = await prisma.rentalListing.create({ data: { vehicleId: vehicle.id, hostId: owner.id, pricePerDay: 1000, location: 'Testville', availableFrom: new Date(Date.now() - day), availableTo: new Date(Date.now() + 30 * day), isActive: true } });
  return { vehicle, listing };
}

const makeBooking = (listing, renter, status) => prisma.rentalBooking.create({ data: { listingId: listing.id, renterId: renter.id, startDate: new Date(Date.now() + day), endDate: new Date(Date.now() + 3 * day), totalPrice: 2040, hostAmount: 2000, platformFee: 40, discountAmount: 0, status } });

async function seed() {
  const attacker = await makeUser({ key: 'attacker', verified: true, balance: 5000 });
  const victim = await makeUser({ key: 'victim', verified: true, balance: 9000 });
  const victimSucceededPayment = await prisma.payment.create({
    data: { userId: victim.id, stripePaymentId: `sectest_${tag}_refund_probe`, amount: 1234, currency: 'INR', status: 'succeeded' },
  });
  const victimPhoneCanary = `synthetic-phone-${tag}`;
  const victimEmergencyCanary = `synthetic-emergency-${tag}`;
  const victimBusinessCanary = `Private synthetic shop ${tag}`;
  await prisma.user.update({ where: { id: victim.id }, data: { phoneNumber: victimPhoneCanary, emergencyContact: victimEmergencyCanary } });
  await prisma.rentalBusinessProfile.create({ data: { userId: victim.id, hostType: 'RENTAL_SHOP', businessName: victimBusinessCanary, address: 'Synthetic test address', contactNumber: '+911234567890', registrationReference: `SYN-${tag}`, status: 'PENDING' } });
  const admin = await makeUser({ key: 'admin', role: 'ADMIN', verified: true });
  const adminBusinessCanary = `Admin synthetic shop ${tag}`;
  await prisma.rentalBusinessProfile.create({ data: { userId: admin.id, hostType: 'RENTAL_SHOP', businessName: adminBusinessCanary, address: 'Synthetic admin address', contactNumber: '+911234567892', registrationReference: `ADMIN-SYN-${tag}`, status: 'PENDING' } });
  const adminTotpSecret = generateTotpSecret();
  await prisma.user.update({ where: { id: admin.id }, data: { totpEnabled: true, totpSecret: seal(adminTotpSecret), totpLastStep: null } });
  const mfaRaceAdmins = [];
  for (let index = 0; index < 5; index += 1) {
    const raceAdmin = await makeUser({ key: `mfa-race-${index}`, role: 'ADMIN' });
    const secret = generateTotpSecret();
    await prisma.user.update({ where: { id: raceAdmin.id }, data: { totpEnabled: true, totpSecret: seal(secret), totpLastStep: null } });
    mfaRaceAdmins.push({ id: raceAdmin.id, code: totpAt(secret, currentStep()) });
  }
  const backupRaceAdmin = await makeUser({ key: 'mfa-backup-race', role: 'ADMIN' });
  const backupRaceSecret = generateTotpSecret();
  await prisma.user.update({ where: { id: backupRaceAdmin.id }, data: { totpEnabled: true, totpSecret: seal(backupRaceSecret), totpLastStep: null } });
  const disableRaceAdmin = await makeUser({ key: 'mfa-disable-race', role: 'ADMIN' });
  const disableRaceSecret = generateTotpSecret();
  await prisma.user.update({ where: { id: disableRaceAdmin.id }, data: { totpEnabled: true, totpSecret: seal(disableRaceSecret), totpLastStep: null } });
  const settlementPeer = await makeUser({ key: 'settlement-peer' });
  const banned = await makeUser({ key: 'banned', verified: true, banned: true });
  const attackerRefreshToken = jwt.sign({ sub: attacker.id }, JWT_REFRESH_SECRET, { expiresIn: '15m' });
  await prisma.user.update({ where: { id: attacker.id }, data: { refreshToken: attackerRefreshToken } });
  const atk = await makeVehicleAndListing(attacker, 'ATK');
  const vic = await makeVehicleAndListing(victim, 'VIC');
  const attackerBooking = await makeBooking(vic.listing, attacker, 'CONFIRMED');
  const attackerPendingBooking = await makeBooking(vic.listing, attacker, 'PENDING');
  const victimBooking = await makeBooking(atk.listing, victim, 'PENDING');
  const victimConfirmed = await makeBooking(atk.listing, victim, 'CONFIRMED');
  const earningBooking = await makeBooking(atk.listing, victim, 'PAID');
  const earning = await prisma.hostEarning.create({
    data: { bookingId: earningBooking.id, hostId: attacker.id, amount: 1234, platformFee: 100, status: 'PENDING', releaseAt: new Date(Date.now() - day) },
  });
  const holdBooking = await makeBooking(atk.listing, victim, 'PAID');
  const holdEarning = await prisma.hostEarning.create({
    data: { bookingId: holdBooking.id, hostId: attacker.id, amount: 432, platformFee: 35, status: 'PENDING', releaseAt: new Date(Date.now() + day) },
  });
  const dueSweepBooking = await makeBooking(atk.listing, victim, 'PAID');
  const dueSweepEarning = await prisma.hostEarning.create({
    data: { bookingId: dueSweepBooking.id, hostId: attacker.id, amount: 876, platformFee: 70, status: 'PENDING', releaseAt: new Date(Date.now() - day) },
  });
  const trip = await prisma.trip.create({ data: { title: 'Victim private trip', destination: 'Nowhere', startDate: new Date(Date.now() + day), endDate: new Date(Date.now() + 5 * day), maxParticipants: 6, status: 'OPEN', isPublic: false, organizerId: victim.id } });
  await prisma.tripMember.create({ data: { tripId: trip.id, userId: victim.id, status: 'APPROVED' } });
  await prisma.tripMember.create({ data: { tripId: trip.id, userId: attacker.id, status: 'PENDING' } });
  const privateChatCanary = 'Private synthetic chat canary';
  await prisma.message.create({ data: { tripId: trip.id, userId: victim.id, content: privateChatCanary } });
  const victimPrivateExpense = await prisma.expense.create({ data: { tripId: trip.id, payerId: victim.id, title: 'Private hotel amount', amount: 780, category: 'ACCOMMODATION', date: new Date() } });
  const victimSettlement = await prisma.tripSettlement.create({ data: { tripId: trip.id, senderId: victim.id, recipientId: admin.id, amountMinor: 7800, upiId: 'synthetic@bank', status: 'OPEN' } });
  const attackerTrip = await prisma.trip.create({ data: { title: 'Attacker private trip', destination: 'Elsewhere', startDate: new Date(Date.now() + day), endDate: new Date(Date.now() + 5 * day), maxParticipants: 6, status: 'OPEN', isPublic: false, organizerId: attacker.id } });
  await prisma.tripMember.create({ data: { tripId: attackerTrip.id, userId: attacker.id, status: 'APPROVED' } });
  const approvedChatCanary = 'Approved synthetic chat canary';
  await prisma.message.create({ data: { tripId: attackerTrip.id, userId: attacker.id, content: approvedChatCanary } });
  const attackerExpense = await prisma.expense.create({ data: { tripId: attackerTrip.id, payerId: attacker.id, title: 'Attacker fuel', amount: 250, category: 'TRANSPORT', date: new Date() } });
  const expenseOwner = await makeUser({ key: 'expense-owner', verified: true });
  const sharedTrip = await prisma.trip.create({ data: { title: 'Synthetic shared expense trip', destination: 'Test City', startDate: new Date(Date.now() + day), endDate: new Date(Date.now() + 5 * day), maxParticipants: 6, status: 'OPEN', isPublic: false, budgetEstimate: 12000, organizerId: expenseOwner.id } });
  await prisma.tripMember.createMany({ data: [
    { tripId: sharedTrip.id, userId: expenseOwner.id, status: 'APPROVED' },
    { tripId: sharedTrip.id, userId: attacker.id, status: 'APPROVED' },
  ] });
  const otherMemberExpense = await prisma.expense.create({ data: { tripId: sharedTrip.id, payerId: expenseOwner.id, title: 'Other member paid fuel', amount: 340, category: 'TRANSPORT', date: new Date() } });
  const victimPendingVerification = await prisma.verification.create({ data: { userId: victim.id, documentType: 'AADHAAR_FRONT', status: 'PENDING', digiLockerId: 'cloudinary://sectest/private-document-placeholder' } });
  const victimReportCanary = 'Private synthetic report canary';
  const victimReport = await prisma.report.create({
    data: {
      reporterId: victim.id,
      category: 'OTHER',
      priority: 'NORMAL',
      subject: 'Synthetic private report',
      description: victimReportCanary,
      messages: { create: { authorId: victim.id, fromAdmin: false, body: victimReportCanary } },
    },
  });
  const victimSavedPlace = await prisma.userSavedPlace.create({
    data: { userId: victim.id, placeId: `victim-place-${tag}`, name: 'Synthetic victim saved place', source: 'EXPLORE' },
  });
  const privateBlogCanary = `Private synthetic blog body ${tag}`;
  const pendingBlog = await prisma.travelBlogPost.create({
    data: { authorId: victim.id, title: `Pending synthetic story ${tag}`, body: `${privateBlogCanary}. This pending travel story is synthetic test content and should stay private until an administrator approves it.`, status: 'PENDING' },
  });
  const victimNotification = await prisma.notification.create({
    data: { userId: victim.id, type: 'SYSTEM', title: 'Synthetic private notification', body: 'Notification ownership canary', isRead: false },
  });
  const attackerNotification = await prisma.notification.create({
    data: { userId: attacker.id, type: 'SYSTEM', title: 'Synthetic caller notification', body: 'Caller-owned notification canary', isRead: false },
  });
  const victimPushToken = `ExpoPushToken[sectest_${tag}_victim_device]`;
  await prisma.pushToken.create({ data: { userId: victim.id, token: victimPushToken, platform: 'android' } });
  const victimOffer = await prisma.offer.create({
    data: { kind: 'DISCOUNT', title: 'Synthetic private offer', message: 'Offer ownership canary', discountType: 'FLAT', discountValue: 50, validUntil: new Date(Date.now() + 3 * day), audience: 'SELECTED', targets: { create: { userId: victim.id } } },
  });
  createdOfferIds.push(victimOffer.id);
  const victimWallet = await prisma.wallet.findUnique({ where: { userId: victim.id } });
  const topupOrderId = `topup_${tag}_victim`;
  await prisma.walletTransaction.create({ data: { walletId: victimWallet.id, type: 'TOPUP', amount: 2500, status: 'PENDING', provider: 'CASHFREE', referenceId: topupOrderId, description: 'Seeded pending top-up' } });
  const attackerWallet = await prisma.wallet.findUnique({ where: { userId: attacker.id } });
  const stuckTopup = await prisma.walletTransaction.create({
    data: { walletId: attackerWallet.id, type: 'TOPUP', amount: 750, status: 'PENDING', provider: 'CASHFREE', referenceId: `topup_${tag}_stuck`, description: 'Synthetic old pending top-up', createdAt: new Date(Date.now() - 60 * 60 * 1000) },
  });
  const pendingWithdrawal = await prisma.walletTransaction.create({
    data: { walletId: victimWallet.id, type: 'WITHDRAW', amount: 700, status: 'PENDING', provider: 'INTERNAL', referenceId: `withdraw_${tag}_pending`, description: 'Synthetic pending withdrawal authorization fixture' },
  });

  return {
    users: { attacker, victim, admin, banned, expenseOwner, settlementPeer },
    tokens: {
      attacker: sign(attacker.id), victim: sign(victim.id), banned: sign(banned.id),
      adminFreshMfa: sign(admin.id, { claims: { mfaAt: Date.now() } }),
      adminStaleMfa: sign(admin.id, { claims: { mfaAt: Date.now() - 13 * 60 * 60 * 1000 } }),
      attackerRefresh: attackerRefreshToken,
      attackerExpired: sign(attacker.id, { expiresIn: -60 }),
      wrongSecret: jwt.sign({ sub: attacker.id }, 'the-wrong-secret-value', { expiresIn: '15m' }),
      forgedVictimSub: jwt.sign({ sub: victim.id }, 'the-wrong-secret-value', { expiresIn: '15m' }),
    },
    fixtures: { attackerVehicleId: atk.vehicle.id, victimVehicleId: vic.vehicle.id, attackerListingId: atk.listing.id, victimListingId: vic.listing.id, attackerBookingId: attackerBooking.id, attackerPendingBookingId: attackerPendingBooking.id, victimBookingId: victimBooking.id, victimConfirmedBookingId: victimConfirmed.id, victimSucceededPaymentId: victimSucceededPayment.id, earningId: earning.id, earningAmount: earning.amount, holdEarningId: holdEarning.id, dueSweepEarningId: dueSweepEarning.id, dueSweepAmount: dueSweepEarning.amount, stuckTopupId: stuckTopup.id, pendingWithdrawalId: pendingWithdrawal.id, pendingBlogId: pendingBlog.id, pendingBlogTitle: pendingBlog.title, privateBlogCanary, victimTripId: trip.id, victimSettlementId: victimSettlement.id, attackerTripId: attackerTrip.id, attackerExpenseId: attackerExpense.id, otherMemberExpenseId: otherMemberExpense.id, sharedTripId: sharedTrip.id, victimPrivateExpenseId: victimPrivateExpense.id, victimTopupOrderId: topupOrderId, victimPendingVerificationId: victimPendingVerification.id, victimReportId: victimReport.id, victimReportCanary, victimSavedPlaceId: victimSavedPlace.id, victimNotificationId: victimNotification.id, victimNotificationTitle: victimNotification.title, attackerNotificationId: attackerNotification.id, victimPushToken, victimOfferId: victimOffer.id, victimOfferTitle: victimOffer.title, victimPhoneCanary, victimEmergencyCanary, victimBusinessCanary, adminBusinessCanary, privateChatCanary, approvedChatCanary, mfaRaceAdmins, backupRaceAdmin: { id: backupRaceAdmin.id, code: totpAt(backupRaceSecret, currentStep()) }, disableRaceAdmin: { id: disableRaceAdmin.id, code: totpAt(disableRaceSecret, currentStep()) } },
  };
}

async function cleanup() {
  if (KEEP) return;
  if (createdPollIds.length) await prisma.tripPoll.deleteMany({ where: { id: { in: createdPollIds } } });
  if (createdOfferIds.length) await prisma.offer.deleteMany({ where: { id: { in: createdOfferIds } } });
  if (seededUserIds.length === 0) return;
  // Children first, then the users (fixtures are all owned by the seeded users).
  const ids = seededUserIds;
  const vehicles = await prisma.vehicle.findMany({ where: { ownerId: { in: ids } }, select: { id: true } });
  const vehicleIds = vehicles.map((v) => v.id);
  const listings = await prisma.rentalListing.findMany({ where: { OR: [{ hostId: { in: ids } }, { vehicleId: { in: vehicleIds } }] }, select: { id: true } });
  const listingIds = listings.map((l) => l.id);
  const trips = await prisma.trip.findMany({ where: { organizerId: { in: ids } }, select: { id: true } });
  const tripIds = trips.map((t) => t.id);
  const earnings = await prisma.hostEarning.findMany({ where: { hostId: { in: ids } }, select: { id: true } });
  const earningIds = earnings.map((earning) => earning.id);
  const blogPosts = await prisma.travelBlogPost.findMany({ where: { authorId: { in: ids } }, select: { id: true } });
  const blogPostIds = blogPosts.map((post) => post.id);
  const verificationRecords = await prisma.verification.findMany({ where: { userId: { in: ids } }, select: { id: true } });
  const verificationIds = verificationRecords.map((item) => item.id);
  const wallets = await prisma.wallet.findMany({ where: { userId: { in: ids } }, select: { id: true } });
  const walletIds = wallets.map((w) => w.id);
  await prisma.rentalBooking.deleteMany({ where: { OR: [{ renterId: { in: ids } }, { listingId: { in: listingIds } }] } });
  await prisma.expense.deleteMany({ where: { tripId: { in: tripIds } } });
  await prisma.tripMember.deleteMany({ where: { OR: [{ userId: { in: ids } }, { tripId: { in: tripIds } }] } });
  await prisma.trip.deleteMany({ where: { id: { in: tripIds } } });
  await prisma.rentalListing.deleteMany({ where: { id: { in: listingIds } } });
  await prisma.vehicle.deleteMany({ where: { id: { in: vehicleIds } } });
  await prisma.walletTransaction.deleteMany({ where: { walletId: { in: walletIds } } });
  await prisma.adminAuditLog.deleteMany({
    where: {
      OR: [
        { adminId: { in: ids } },
        { action: 'EARNING_RELEASE_DUE', targetType: 'EARNING', targetId: null, adminId: null, createdAt: { gte: runStartedAt } },
        { targetType: 'USER', targetId: { in: ids } },
        ...(verificationIds.length ? [{ targetType: 'VERIFICATION', targetId: { in: verificationIds } }] : []),
        ...(earningIds.length ? [{ targetType: 'EARNING', targetId: { in: earningIds } }] : []),
        ...(blogPostIds.length ? [{ targetType: 'TRAVEL_BLOG', targetId: { in: blogPostIds } }] : []),
      ],
    },
  });
  await prisma.verification.deleteMany({ where: { userId: { in: ids } } });
  await prisma.policyAcceptance.deleteMany({ where: { userId: { in: ids } } });
  await prisma.payment.deleteMany({ where: { userId: { in: ids } } });
  await prisma.wallet.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
}

// ---- the attacks ----------------------------------------------------------
async function run(ctx) {
  const { users, tokens, fixtures } = ctx;
  const atk = tokens.attacker; const vic = tokens.victim;
  let r;

  const paymentBeforeUnauthorizedRefund = await prisma.payment.findUnique({ where: { id: fixtures.victimSucceededPaymentId }, select: { status: true } });
  const paymentListAsUser = await http('GET', '/admin/payments', { token: atk });
  const paymentRefundAsUser = await http('POST', `/admin/payments/${fixtures.victimSucceededPaymentId}/refund`, { token: atk, body: {} });
  const paymentRefundWithStaleMfa = await http('POST', `/admin/payments/${fixtures.victimSucceededPaymentId}/refund`, { token: tokens.adminStaleMfa, body: {} });
  const paymentAfterUnauthorizedRefund = await prisma.payment.findUnique({ where: { id: fixtures.victimSucceededPaymentId }, select: { status: true } });
  check({ id: 'B63', name: 'Payment listing and refund require admin authorization with fresh MFA', category: 'auth', severity: 'critical', pass: paymentListAsUser.status === 403 && paymentRefundAsUser.status === 403 && paymentRefundWithStaleMfa.status === 403 && paymentBeforeUnauthorizedRefund?.status === 'succeeded' && paymentAfterUnauthorizedRefund?.status === 'succeeded', detail: `list/user-refund/stale-MFA-refund statuses ${paymentListAsUser.status}/${paymentRefundAsUser.status}/${paymentRefundWithStaleMfa.status}; succeeded payment unchanged ${paymentBeforeUnauthorizedRefund?.status === 'succeeded' && paymentAfterUnauthorizedRefund?.status === 'succeeded'}` });

  const offerProbeTitle = `Unauthorized synthetic offer ${tag}`;
  const offerProbeBody = { kind: 'CREDIT', title: offerProbeTitle, message: 'Synthetic authorization boundary probe', audience: 'SELECTED', userIds: [users.victim.id], creditAmount: 75 };
  const victimOfferBeforeAdminProbe = await prisma.offer.findUnique({ where: { id: fixtures.victimOfferId }, select: { status: true } });
  const victimWalletBeforeAdminOfferProbe = await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { balance: true, promoBalance: true } });
  const adminOfferListAsUser = await http('GET', '/admin/offers', { token: atk });
  const adminOfferPreviewAsUser = await http('POST', '/admin/offers/preview', { token: atk, body: { audience: 'SELECTED', userIds: [users.victim.id] } });
  const adminOfferCreateAsUser = await http('POST', '/admin/offers', { token: atk, body: offerProbeBody });
  const adminOfferEndAsUser = await http('POST', `/admin/offers/${fixtures.victimOfferId}/end`, { token: atk, body: {} });
  const adminOfferEndWithStaleMfa = await http('POST', `/admin/offers/${fixtures.victimOfferId}/end`, { token: tokens.adminStaleMfa, body: {} });
  const unauthorizedOfferRows = await prisma.offer.findMany({ where: { title: offerProbeTitle }, select: { id: true } });
  unauthorizedOfferRows.forEach(({ id }) => createdOfferIds.push(id));
  const victimOfferAfterAdminProbe = await prisma.offer.findUnique({ where: { id: fixtures.victimOfferId }, select: { status: true } });
  const victimWalletAfterAdminOfferProbe = await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { balance: true, promoBalance: true } });
  check({ id: 'B64', name: 'Offer listing, preview, create and end require admin authorization with fresh MFA', category: 'auth', severity: 'critical', pass: adminOfferListAsUser.status === 403 && adminOfferPreviewAsUser.status === 403 && adminOfferCreateAsUser.status === 403 && adminOfferEndAsUser.status === 403 && adminOfferEndWithStaleMfa.status === 403 && unauthorizedOfferRows.length === 0 && victimOfferBeforeAdminProbe?.status === 'ACTIVE' && victimOfferAfterAdminProbe?.status === 'ACTIVE' && victimWalletBeforeAdminOfferProbe?.balance === victimWalletAfterAdminOfferProbe?.balance && victimWalletBeforeAdminOfferProbe?.promoBalance === victimWalletAfterAdminOfferProbe?.promoBalance, detail: `list/preview/create/user-end/stale-MFA-end statuses ${adminOfferListAsUser.status}/${adminOfferPreviewAsUser.status}/${adminOfferCreateAsUser.status}/${adminOfferEndAsUser.status}/${adminOfferEndWithStaleMfa.status}; unauthorized offers ${unauthorizedOfferRows.length}; assigned offer remains ${victimOfferAfterAdminProbe?.status}; wallet unchanged ${victimWalletBeforeAdminOfferProbe?.balance === victimWalletAfterAdminOfferProbe?.balance && victimWalletBeforeAdminOfferProbe?.promoBalance === victimWalletAfterAdminOfferProbe?.promoBalance}` });

  const victimRoleBeforeAdminProbe = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { role: true } }))?.role;
  const roleChangeAsUser = await http('PUT', `/admin/users/${users.victim.id}/role`, { token: atk, body: { role: 'ADMIN' } });
  const roleChangeWithStaleMfa = await http('PUT', `/admin/users/${users.victim.id}/role`, { token: tokens.adminStaleMfa, body: { role: 'ADMIN' } });
  const sqlShapedAdminUserId = await http('PUT', '/admin/users/%27%20OR%201%3D1--/role', { token: tokens.adminFreshMfa, body: { role: 'ADMIN' } });
  const invalidAdminRole = await http('PUT', `/admin/users/${users.victim.id}/role`, { token: tokens.adminFreshMfa, body: { role: { $ne: 'USER' } } });
  const selfAdminDemotion = await http('PUT', `/admin/users/${users.admin.id}/role`, { token: tokens.adminFreshMfa, body: { role: 'USER' } });
  const victimRoleAfterDeniedAdminProbe = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { role: true } }))?.role;
  const adminRoleAfterSelfDemotion = (await prisma.user.findUnique({ where: { id: users.admin.id }, select: { role: true } }))?.role;
  const authorizedRoleChange = await http('PUT', `/admin/users/${users.victim.id}/role`, { token: tokens.adminFreshMfa, body: { role: 'ADMIN' } });
  const victimRoleAfterAuthorizedChange = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { role: true } }))?.role;
  const roleRestore = await http('PUT', `/admin/users/${users.victim.id}/role`, { token: tokens.adminFreshMfa, body: { role: 'USER' } });
  const victimRoleAfterRestore = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { role: true } }))?.role;
  check({ id: 'B66', name: 'Admin role changes enforce privilege, MFA, ID, value and self-demotion guards', category: 'privilege', severity: 'critical', pass: roleChangeAsUser.status === 403 && roleChangeWithStaleMfa.status === 403 && sqlShapedAdminUserId.status === 404 && invalidAdminRole.status === 400 && selfAdminDemotion.status === 400 && victimRoleBeforeAdminProbe === 'USER' && victimRoleAfterDeniedAdminProbe === 'USER' && adminRoleAfterSelfDemotion === 'ADMIN' && authorizedRoleChange.status === 200 && authorizedRoleChange.json?.data?.role === 'ADMIN' && victimRoleAfterAuthorizedChange === 'ADMIN' && roleRestore.status === 200 && victimRoleAfterRestore === 'USER', detail: `user/stale-MFA/SQL-ID/invalid-role/self-demotion/fresh-admin/restore statuses ${roleChangeAsUser.status}/${roleChangeWithStaleMfa.status}/${sqlShapedAdminUserId.status}/${invalidAdminRole.status}/${selfAdminDemotion.status}/${authorizedRoleChange.status}/${roleRestore.status}; victim role USER→${victimRoleAfterAuthorizedChange}→${victimRoleAfterRestore}; admin remains ${adminRoleAfterSelfDemotion}` });

  const victimPromoBeforeAdminProbe = await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { promoBalance: true } });
  const promoGrantAsUser = await http('POST', `/admin/users/${users.victim.id}/promo`, { token: atk, body: { amount: 250, reason: 'unauthorized synthetic grant' } });
  const promoGrantWithStaleMfa = await http('POST', `/admin/users/${users.victim.id}/promo`, { token: tokens.adminStaleMfa, body: { amount: 250, reason: 'stale MFA synthetic grant' } });
  const sqlShapedPromoTarget = await http('POST', '/admin/users/%27%20OR%201%3D1--/promo', { token: tokens.adminFreshMfa, body: { amount: 250, reason: 'synthetic target probe' } });
  const invalidPromoAmount = await http('POST', `/admin/users/${users.victim.id}/promo`, { token: tokens.adminFreshMfa, body: { amount: { $gt: 0 }, reason: 'synthetic malformed amount' } });
  const victimPromoAfterAdminProbe = await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { promoBalance: true } });
  check({ id: 'B68', name: 'Admin promo credits reject regular users, stale MFA, SQL-shaped IDs and malformed amounts without wallet mutation', category: 'payment', severity: 'critical', pass: promoGrantAsUser.status === 403 && promoGrantWithStaleMfa.status === 403 && sqlShapedPromoTarget.status === 404 && invalidPromoAmount.status === 400 && victimPromoBeforeAdminProbe?.promoBalance === victimPromoAfterAdminProbe?.promoBalance, detail: `user/stale-MFA/SQL-ID/invalid-amount statuses ${promoGrantAsUser.status}/${promoGrantWithStaleMfa.status}/${sqlShapedPromoTarget.status}/${invalidPromoAmount.status}; promo balance unchanged ${victimPromoBeforeAdminProbe?.promoBalance === victimPromoAfterAdminProbe?.promoBalance}` });

  const waitlistAsAnonymous = await http('GET', '/admin/waitlist');
  const waitlistAsUser = await http('GET', '/admin/waitlist', { token: atk });
  const waitlistWithStaleMfa = await http('GET', '/admin/waitlist', { token: tokens.adminStaleMfa });
  const waitlistSqlPage = await http('GET', '/admin/waitlist?page=%27%20OR%201%3D1--', { token: tokens.adminFreshMfa });
  const waitlistExtremePage = await http('GET', '/admin/waitlist?page=999999999999999999999', { token: tokens.adminFreshMfa });
  check({ id: 'B69', name: 'Private waitlist data requires fresh admin MFA and SQL-shaped/extreme pagination cannot alter query scope', category: 'privacy', severity: 'high', pass: waitlistAsAnonymous.status === 401 && waitlistAsUser.status === 403 && waitlistWithStaleMfa.status === 403 && waitlistSqlPage.status === 200 && waitlistSqlPage.json?.data?.page === 1 && waitlistSqlPage.headers?.get('cache-control')?.includes('no-store') && waitlistExtremePage.status === 200 && waitlistExtremePage.json?.data?.page === 10000, detail: `anonymous/user/stale-MFA/SQL-page/extreme-page statuses ${waitlistAsAnonymous.status}/${waitlistAsUser.status}/${waitlistWithStaleMfa.status}/${waitlistSqlPage.status}/${waitlistExtremePage.status}; SQL page resolved to ${waitlistSqlPage.json?.data?.page}, extreme page clamped to ${waitlistExtremePage.json?.data?.page}; no-store ${waitlistSqlPage.headers?.get('cache-control')?.includes('no-store')}` });

  const broadcastProbeTitle = `Synthetic security broadcast ${tag}`;
  const broadcastProbeBody = { title: broadcastProbeTitle, body: 'Synthetic authorization check only.', audience: 'ALL' };
  const notificationsBeforeBroadcastProbe = await prisma.notification.count({ where: { userId: { in: seededUserIds }, title: broadcastProbeTitle } });
  const broadcastAsAnonymous = await http('POST', '/admin/broadcasts', { body: broadcastProbeBody });
  const broadcastAsUser = await http('POST', '/admin/broadcasts', { token: atk, body: broadcastProbeBody });
  const broadcastWithStaleMfa = await http('POST', '/admin/broadcasts', { token: tokens.adminStaleMfa, body: broadcastProbeBody });
  const broadcastWithSqlAudience = await http('POST', '/admin/broadcasts', { token: tokens.adminFreshMfa, body: { ...broadcastProbeBody, audience: { $ne: 'ALL' } } });
  const deniedBroadcastRows = await prisma.broadcast.findMany({ where: { title: broadcastProbeTitle }, select: { id: true } });
  const notificationsAfterBroadcastProbe = await prisma.notification.count({ where: { userId: { in: seededUserIds }, title: broadcastProbeTitle } });
  check({ id: 'B70', name: 'Admin broadcasts require fresh MFA and SQL-shaped audience cannot create notifications', category: 'privilege', severity: 'critical', pass: broadcastAsAnonymous.status === 401 && broadcastAsUser.status === 403 && broadcastWithStaleMfa.status === 403 && broadcastWithSqlAudience.status === 400 && deniedBroadcastRows.length === 0 && notificationsBeforeBroadcastProbe === notificationsAfterBroadcastProbe, detail: `anonymous/user/stale-MFA/SQL-audience statuses ${broadcastAsAnonymous.status}/${broadcastAsUser.status}/${broadcastWithStaleMfa.status}/${broadcastWithSqlAudience.status}; broadcast rows ${deniedBroadcastRows.length}; matching notifications ${notificationsBeforeBroadcastProbe}->${notificationsAfterBroadcastProbe}` });

  const withdrawalBeforeAdminProbe = await prisma.walletTransaction.findUnique({ where: { id: fixtures.pendingWithdrawalId }, select: { status: true, amount: true, wallet: { select: { balance: true } } } });
  const withdrawalListAsAnonymous = await http('GET', '/admin/wallet/withdrawals');
  const withdrawalListAsUser = await http('GET', '/admin/wallet/withdrawals', { token: atk });
  const withdrawalListWithStaleMfa = await http('GET', '/admin/wallet/withdrawals', { token: tokens.adminStaleMfa });
  const withdrawalCompleteAsUser = await http('POST', `/admin/wallet/withdrawals/${fixtures.pendingWithdrawalId}/complete`, { token: atk, body: { reference: 'SYNTH-UTR-1234' } });
  const withdrawalCompleteWithStaleMfa = await http('POST', `/admin/wallet/withdrawals/${fixtures.pendingWithdrawalId}/complete`, { token: tokens.adminStaleMfa, body: { reference: 'SYNTH-UTR-1234' } });
  const withdrawalRejectAsUser = await http('POST', `/admin/wallet/withdrawals/${fixtures.pendingWithdrawalId}/reject`, { token: atk, body: { reason: 'synthetic rejection test' } });
  const withdrawalRejectWithStaleMfa = await http('POST', `/admin/wallet/withdrawals/${fixtures.pendingWithdrawalId}/reject`, { token: tokens.adminStaleMfa, body: { reason: 'synthetic rejection test' } });
  const withdrawalCompleteSqlId = await http('POST', '/admin/wallet/withdrawals/%27%20OR%201%3D1--/complete', { token: tokens.adminFreshMfa, body: { reference: 'SYNTH-UTR-1234' } });
  const withdrawalRejectSqlId = await http('POST', '/admin/wallet/withdrawals/%27%20OR%201%3D1--/reject', { token: tokens.adminFreshMfa, body: { reason: 'synthetic SQL-shaped ID probe' } });
  const withdrawalAfterAdminProbe = await prisma.walletTransaction.findUnique({ where: { id: fixtures.pendingWithdrawalId }, select: { status: true, amount: true, wallet: { select: { balance: true } } } });
  const withdrawalProbeNotifications = await prisma.notification.count({ where: { userId: users.victim.id, title: { in: ['Withdrawal sent', 'Withdrawal returned to wallet'] } } });
  check({ id: 'B71', name: 'Admin withdrawal listing and payout mutations enforce fresh MFA and resist URL-ID tampering', category: 'payment', severity: 'critical', pass: withdrawalListAsAnonymous.status === 401 && withdrawalListAsUser.status === 403 && withdrawalListWithStaleMfa.status === 403 && withdrawalCompleteAsUser.status === 403 && withdrawalCompleteWithStaleMfa.status === 403 && withdrawalRejectAsUser.status === 403 && withdrawalRejectWithStaleMfa.status === 403 && withdrawalCompleteSqlId.status === 404 && withdrawalRejectSqlId.status === 404 && withdrawalBeforeAdminProbe?.status === 'PENDING' && withdrawalAfterAdminProbe?.status === 'PENDING' && withdrawalAfterAdminProbe?.amount === withdrawalBeforeAdminProbe?.amount && withdrawalAfterAdminProbe?.wallet?.balance === withdrawalBeforeAdminProbe?.wallet?.balance && withdrawalProbeNotifications === 0, detail: `list anonymous/user/stale-MFA; complete user/stale-MFA/SQL-ID; reject user/stale-MFA/SQL-ID statuses ${withdrawalListAsAnonymous.status}/${withdrawalListAsUser.status}/${withdrawalListWithStaleMfa.status}; ${withdrawalCompleteAsUser.status}/${withdrawalCompleteWithStaleMfa.status}/${withdrawalCompleteSqlId.status}; ${withdrawalRejectAsUser.status}/${withdrawalRejectWithStaleMfa.status}/${withdrawalRejectSqlId.status}; pending withdrawal and wallet unchanged ${withdrawalAfterAdminProbe?.status === 'PENDING' && withdrawalAfterAdminProbe?.wallet?.balance === withdrawalBeforeAdminProbe?.wallet?.balance}; notifications ${withdrawalProbeNotifications}` });

  const attackerWalletForRead = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const victimWalletForRead = await prisma.wallet.findUnique({ where: { userId: users.victim.id } });
  const anonymousWalletRead = await http('GET', '/wallet?userId=' + encodeURIComponent(users.victim.id));
  const forgedWalletRead = await http('GET', `/wallet?userId=${encodeURIComponent(users.victim.id)}`, { token: atk });
  const forgedTransactionRead = await http('GET', `/wallet/transactions?walletId=${encodeURIComponent(victimWalletForRead.id)}&userId=${encodeURIComponent(users.victim.id)}&limit=-500`, { token: atk });
  const attackerTransactionRows = forgedTransactionRead.json?.data || [];
  check({ id: 'B72', name: 'Wallet and transaction reads ignore forged owner IDs and keep pagination bounded', category: 'access-control', severity: 'high', pass: anonymousWalletRead.status === 401 && forgedWalletRead.status === 200 && forgedWalletRead.json?.data?.id === attackerWalletForRead.id && forgedTransactionRead.status === 200 && attackerTransactionRows.some((row) => row.referenceId === `topup_${tag}_stuck`) && attackerTransactionRows.every((row) => row.walletId === attackerWalletForRead.id) && attackerTransactionRows.every((row) => row.referenceId !== fixtures.victimTopupOrderId) && attackerTransactionRows.length <= 50 && victimWalletForRead.id !== attackerWalletForRead.id, detail: `anonymous/user-tampered wallet statuses ${anonymousWalletRead.status}/${forgedWalletRead.status}; wallet owner preserved ${forgedWalletRead.json?.data?.id === attackerWalletForRead.id}; transaction status ${forgedTransactionRead.status}; own rows ${attackerTransactionRows.length}; victim top-up exposed ${attackerTransactionRows.some((row) => row.referenceId === fixtures.victimTopupOrderId)}` });

  const anonymousTripList = await http('GET', '/trips/mine?userId=' + encodeURIComponent(users.victim.id));
  const forgedTripList = await http('GET', `/trips/mine?userId=${encodeURIComponent(users.victim.id)}&organizerId=${encodeURIComponent(users.victim.id)}`, { token: atk });
  const sqlSearchTripList = await http('GET', '/trips/mine?search=%27%20OR%201%3D1--', { token: atk });
  const forgedTripRows = forgedTripList.json?.data || [];
  const sqlSearchTripRows = sqlSearchTripList.json?.data || [];
  check({ id: 'B73', name: 'My trips ignores forged owner filters and SQL-shaped search stays caller-scoped', category: 'access-control', severity: 'high', pass: anonymousTripList.status === 401 && forgedTripList.status === 200 && forgedTripRows.some((row) => row.id === fixtures.attackerTripId) && forgedTripRows.every((row) => row.organizerId !== users.victim.id) && forgedTripRows.every((row) => row.id !== fixtures.victimTripId) && sqlSearchTripList.status === 200 && sqlSearchTripRows.every((row) => row.organizerId !== users.victim.id) && sqlSearchTripRows.every((row) => row.id !== fixtures.victimTripId), detail: `anonymous/forged/search statuses ${anonymousTripList.status}/${forgedTripList.status}/${sqlSearchTripList.status}; forged query returned attacker trip ${forgedTripRows.some((row) => row.id === fixtures.attackerTripId)} and victim trip ${forgedTripRows.some((row) => row.id === fixtures.victimTripId)}; SQL search returned victim trip ${sqlSearchTripRows.some((row) => row.id === fixtures.victimTripId)}` });

  const adminSensitiveReadPaths = [
    '/admin/users', '/admin/trips', '/admin/hosts', '/admin/vehicles',
    '/admin/rentals/listings', '/admin/rentals/bookings', '/admin/wallet/transactions',
    '/admin/audit', '/admin/reports', '/admin/website-growth',
  ];
  const adminReadGateResults = await Promise.all(adminSensitiveReadPaths.map(async (path) => {
    const [anonymous, regularUser, staleMfa] = await Promise.all([
      http('GET', path),
      http('GET', path, { token: atk }),
      http('GET', path, { token: tokens.adminStaleMfa }),
    ]);
    return { path, anonymous: anonymous.status, regularUser: regularUser.status, staleMfa: staleMfa.status };
  }));
  const adminReadGatesPass = adminReadGateResults.every((result) => result.anonymous === 401 && result.regularUser === 403 && result.staleMfa === 403);
  check({ id: 'B74', name: 'Sensitive admin read routes require an authenticated admin with recent MFA', category: 'privilege', severity: 'critical', pass: adminReadGatesPass, detail: adminReadGateResults.map(({ path, anonymous, regularUser, staleMfa }) => `${path}=${anonymous}/${regularUser}/${staleMfa}`).join(', ') });

  const sqlShapedUserSearch = await http('GET', `/admin/users?search=${encodeURIComponent(`${tag}' OR '1'='1`)}`, { token: tokens.adminFreshMfa });
  const sqlShapedUserRows = sqlShapedUserSearch.json?.data || [];
  check({ id: 'B75', name: 'Admin user search treats SQL-shaped input as literal text', category: 'injection', severity: 'high', pass: sqlShapedUserSearch.status === 200 && sqlShapedUserRows.length === 0 && sqlShapedUserSearch.json?.pagination?.total === 0, detail: `status ${sqlShapedUserSearch.status}; returned rows ${sqlShapedUserRows.length}; total ${sqlShapedUserSearch.json?.pagination?.total}` });

  const userDetailPath = `/admin/users/${users.victim.id}/detail`;
  const userDetailAnonymous = await http('GET', userDetailPath);
  const userDetailAsUser = await http('GET', userDetailPath, { token: atk });
  const userDetailStaleMfa = await http('GET', userDetailPath, { token: tokens.adminStaleMfa });
  const sqlShapedUserDetailId = await http('GET', '/admin/users/%27%20OR%201%3D1--/detail', { token: tokens.adminFreshMfa });
  const userDetailFreshAdmin = await http('GET', userDetailPath, { token: tokens.adminFreshMfa });
  const userDetailData = userDetailFreshAdmin.json?.data;
  const userDetailGatePass = userDetailAnonymous.status === 401 && userDetailAsUser.status === 403 && userDetailStaleMfa.status === 403 && !userDetailAnonymous.json?.data && !userDetailAsUser.json?.data && !userDetailStaleMfa.json?.data && sqlShapedUserDetailId.status === 404 && userDetailFreshAdmin.status === 200 && userDetailData?.user?.id === users.victim.id && userDetailData?.user?.phoneNumber === fixtures.victimPhoneCanary;
  check({ id: 'B84', name: 'Detailed user PII and account records require admin with fresh MFA', category: 'privilege', severity: 'critical', pass: userDetailGatePass, detail: `anonymous/user/stale-MFA/SQL-ID/fresh-admin statuses ${userDetailAnonymous.status}/${userDetailAsUser.status}/${userDetailStaleMfa.status}/${sqlShapedUserDetailId.status}/${userDetailFreshAdmin.status}; denied responses contain no detail and authorized synthetic record matched ${userDetailGatePass}` });

  const forgedUberState = Buffer.from(JSON.stringify({ userId: users.victim.id })).toString('base64url');
  const forgedUberCallback = await http('GET', `/rides/auth/uber/callback?code=synthetic-code&state=${encodeURIComponent(forgedUberState)}`);
  const signedUberState = createUberOAuthState(users.attacker.id, JWT_SECRET);
  const injectedUberReason = '</script><img src=x onerror=alert(1)>&"';
  const safeUberCallback = await http('GET', `/rides/auth/uber/callback?error=access_denied&state=${encodeURIComponent(signedUberState)}&error_description=${encodeURIComponent(injectedUberReason)}`);
  const safeUberCsp = safeUberCallback.headers?.get('content-security-policy') || '';
  const safeUberHtml = safeUberCallback.text || '';
  const safeUberNonce = safeUberHtml.match(/<script nonce="([^"]+)">/)?.[1];
  const globalCspResponse = await http('GET', '/rides/providers');
  const globalCsp = globalCspResponse.headers?.get('content-security-policy') || '';
  const uberCallbackSafe = forgedUberCallback.status === 400 && !forgedUberCallback.text?.includes(users.victim.id) && safeUberCallback.status === 400 && !safeUberHtml.includes('<img src=x') && safeUberHtml.includes('&lt;/script&gt;') && safeUberHtml.includes('\\u003c/script\\u003e') && !!safeUberNonce && safeUberCsp.includes(`script-src 'nonce-${safeUberNonce}'`) && !safeUberCsp.includes('unsafe-inline') && safeUberCallback.headers?.get('cache-control')?.includes('no-store') && globalCspResponse.status === 200 && globalCsp.includes("style-src 'self'") && !globalCsp.includes('unsafe-inline') && !globalCsp.includes('https:');
  check({ id: 'B85', name: 'Uber OAuth callback rejects forged state and safely encodes provider errors', category: 'injection', severity: 'high', pass: uberCallbackSafe, detail: `forged-state/provider-error/global-policy statuses ${forgedUberCallback.status}/${safeUberCallback.status}/${globalCspResponse.status}; script payload escaped and both CSP policies are scoped ${uberCallbackSafe}` });

  const premiumPriceBeforeUnauthorizedMutation = await prisma.appSetting.findUnique({ where: { key: 'premium_banner_price_inr' } });
  const premiumPriceMutationBody = { price: 987654 };
  const premiumPriceAnonymousMutation = await http('PUT', '/admin/pricing/premium-banner', { body: premiumPriceMutationBody });
  const premiumPriceUserMutation = await http('PUT', '/admin/pricing/premium-banner', { token: atk, body: premiumPriceMutationBody });
  const premiumPriceStaleMfaMutation = await http('PUT', '/admin/pricing/premium-banner', { token: tokens.adminStaleMfa, body: premiumPriceMutationBody });
  const premiumPriceAfterUnauthorizedMutation = await prisma.appSetting.findUnique({ where: { key: 'premium_banner_price_inr' } });
  const premiumPriceUnchanged = JSON.stringify(premiumPriceBeforeUnauthorizedMutation) === JSON.stringify(premiumPriceAfterUnauthorizedMutation);
  check({ id: 'B79', name: 'Premium banner pricing mutation requires admin authorization with fresh MFA', category: 'privilege', severity: 'critical', pass: premiumPriceAnonymousMutation.status === 401 && premiumPriceUserMutation.status === 403 && premiumPriceStaleMfaMutation.status === 403 && premiumPriceUnchanged, detail: `anonymous/user/stale-MFA statuses ${premiumPriceAnonymousMutation.status}/${premiumPriceUserMutation.status}/${premiumPriceStaleMfaMutation.status}; setting unchanged ${premiumPriceUnchanged}` });

  const anonymousReadiness = await http('GET', `/trips/${fixtures.sharedTripId}/budget-readiness`);
  const memberReadiness = await http('GET', `/trips/${fixtures.sharedTripId}/budget-readiness`, { token: atk });
  const outsiderReadiness = await http('GET', `/trips/${fixtures.sharedTripId}/budget-readiness`, { token: tokens.victim });
  const sqlReadinessId = await http('GET', '/trips/%27%20OR%20%271%27%3D%271--/budget-readiness', { token: atk });
  const forgedReadinessWrite = await http('PUT', `/trips/${fixtures.sharedTripId}/budget-readiness`, { token: atk, body: { budgetCeiling: 15000, userId: users.victim.id, tripId: fixtures.victimTripId } });
  const memberReadinessRow = await prisma.tripBudgetReadiness.findUnique({ where: { tripId_userId: { tripId: fixtures.sharedTripId, userId: users.attacker.id } }, select: { budgetCeiling: true } });
  const forgedReadinessRow = await prisma.tripBudgetReadiness.findUnique({ where: { tripId_userId: { tripId: fixtures.sharedTripId, userId: users.victim.id } }, select: { budgetCeiling: true } });
  check({ id: 'B80', name: 'Trip budget readiness is participant-only, caller-scoped, and rejects SQL-shaped URL IDs', category: 'access-control', severity: 'high', pass: anonymousReadiness.status === 401 && memberReadiness.status === 200 && memberReadiness.json?.data?.yourBudgetCeiling === null && !Object.hasOwn(memberReadiness.json?.data || {}, 'memberBudgets') && outsiderReadiness.status === 403 && sqlReadinessId.status === 404 && forgedReadinessWrite.status === 200 && memberReadinessRow?.budgetCeiling === 15000 && forgedReadinessRow === null, detail: `anonymous/member/outsider/SQL-ID/write statuses ${anonymousReadiness.status}/${memberReadiness.status}/${outsiderReadiness.status}/${sqlReadinessId.status}/${forgedReadinessWrite.status}; response scoped to caller and forged owner row absent ${forgedReadinessRow === null}` });

  const organizerToken = sign(users.expenseOwner.id);
  const sqlItineraryId = await http('GET', `/trips/${encodeURIComponent("' OR '1'='1--")}/itinerary`, { token: atk });
  const privateItineraryOwner = await http('GET', `/trips/${fixtures.sharedTripId}/itinerary`, { token: organizerToken });
  const privateItineraryMember = await http('GET', `/trips/${fixtures.sharedTripId}/itinerary`, { token: atk });
  const privateItineraryOutsider = await http('GET', `/trips/${fixtures.sharedTripId}/itinerary`, { token: tokens.victim });
  const itineraryCanary = `Synthetic itinerary canary ${tag}`;
  const organizerCreateItinerary = await http('POST', `/trips/${fixtures.sharedTripId}/itinerary`, { token: organizerToken, body: { title: itineraryCanary, dayNumber: 1, tripId: fixtures.attackerTripId, id: fixtures.victimTripId } });
  const createdItineraryId = organizerCreateItinerary.json?.data?.id;
  const createdItineraryRow = createdItineraryId ? await prisma.itineraryItem.findUnique({ where: { id: createdItineraryId }, select: { tripId: true, title: true } }) : null;
  const memberEditItinerary = createdItineraryId ? await http('PUT', `/trips/${fixtures.sharedTripId}/itinerary/${createdItineraryId}`, { token: atk, body: { title: 'Unauthorized changed title' } }) : { status: 0 };
  const foreignTripEditItinerary = createdItineraryId ? await http('PUT', `/trips/${fixtures.attackerTripId}/itinerary/${createdItineraryId}`, { token: atk, body: { title: 'Cross-trip changed title' } }) : { status: 0 };
  const foreignTripDeleteItinerary = createdItineraryId ? await http('DELETE', `/trips/${fixtures.attackerTripId}/itinerary/${createdItineraryId}`, { token: atk }) : { status: 0 };
  const itineraryAfterAttacks = createdItineraryId ? await prisma.itineraryItem.findUnique({ where: { id: createdItineraryId }, select: { tripId: true, title: true } }) : null;
  check({ id: 'B81', name: 'Itinerary access and nested writes enforce organizer role and trip ownership', category: 'access-control', severity: 'high', pass: sqlItineraryId.status === 404 && privateItineraryOwner.status === 200 && privateItineraryMember.status === 200 && privateItineraryOutsider.status === 404 && organizerCreateItinerary.status === 201 && createdItineraryRow?.tripId === fixtures.sharedTripId && createdItineraryRow?.title === itineraryCanary && memberEditItinerary.status === 403 && foreignTripEditItinerary.status === 404 && foreignTripDeleteItinerary.status === 404 && itineraryAfterAttacks?.tripId === fixtures.sharedTripId && itineraryAfterAttacks?.title === itineraryCanary, detail: `SQL-ID/owner/member/outsider/create/member-edit/cross-edit/cross-delete statuses ${sqlItineraryId.status}/${privateItineraryOwner.status}/${privateItineraryMember.status}/${privateItineraryOutsider.status}/${organizerCreateItinerary.status}/${memberEditItinerary.status}/${foreignTripEditItinerary.status}/${foreignTripDeleteItinerary.status}; forged IDs ignored and item unchanged ${itineraryAfterAttacks?.tripId === fixtures.sharedTripId && itineraryAfterAttacks?.title === itineraryCanary}` });

  const boardIdeaTitle = `Synthetic board idea ${tag}`;
  const memberCreateBoardIdea = await http('POST', `/trips/${fixtures.sharedTripId}/place-ideas`, { token: atk, body: { title: boardIdeaTitle, dayNumber: 1, tripId: fixtures.attackerTripId, authorId: users.victim.id } });
  const boardIdeaId = memberCreateBoardIdea.json?.data?.id;
  const boardIdeaRow = boardIdeaId ? await prisma.tripPlaceIdea.findUnique({ where: { id: boardIdeaId }, select: { tripId: true, authorId: true, title: true } }) : null;
  const memberVoteBoardIdea = boardIdeaId ? await http('PUT', `/trips/${fixtures.sharedTripId}/place-ideas/${boardIdeaId}/vote`, { token: atk, body: { vote: true, userId: users.victim.id, ideaId: fixtures.victimTripId } }) : { status: 0 };
  const memberVoteRow = boardIdeaId ? await prisma.tripPlaceIdeaVote.findUnique({ where: { ideaId_userId: { ideaId: boardIdeaId, userId: users.attacker.id } } }) : null;
  const forgedVoteRow = boardIdeaId ? await prisma.tripPlaceIdeaVote.findUnique({ where: { ideaId_userId: { ideaId: boardIdeaId, userId: users.victim.id } } }) : null;
  const memberCommentBoardIdea = boardIdeaId ? await http('POST', `/trips/${fixtures.sharedTripId}/place-ideas/${boardIdeaId}/comments`, { token: atk, body: { body: `Synthetic comment ${tag}`, authorId: users.victim.id, ideaId: fixtures.victimTripId } }) : { status: 0 };
  const htmlCommentBoardIdea = boardIdeaId ? await http('POST', `/trips/${fixtures.sharedTripId}/place-ideas/${boardIdeaId}/comments`, { token: atk, body: { body: '<script>alert(1)</script>' } }) : { status: 0 };
  const outsiderVoteBoardIdea = boardIdeaId ? await http('PUT', `/trips/${fixtures.sharedTripId}/place-ideas/${boardIdeaId}/vote`, { token: tokens.victim, body: { vote: true } }) : { status: 0 };
  const crossTripDeleteBoardIdea = boardIdeaId ? await http('DELETE', `/trips/${fixtures.attackerTripId}/place-ideas/${boardIdeaId}`, { token: atk }) : { status: 0 };
  const boardIdeaAfterAttacks = boardIdeaId ? await prisma.tripPlaceIdea.findUnique({ where: { id: boardIdeaId }, select: { tripId: true, authorId: true, title: true, _count: { select: { comments: true } } } }) : null;
  check({ id: 'B82', name: 'Trip place-board writes enforce participant ownership and reject HTML comments', category: 'access-control', severity: 'high', pass: memberCreateBoardIdea.status === 201 && boardIdeaRow?.tripId === fixtures.sharedTripId && boardIdeaRow?.authorId === users.attacker.id && boardIdeaRow?.title === boardIdeaTitle && memberVoteBoardIdea.status === 200 && !!memberVoteRow && forgedVoteRow === null && memberCommentBoardIdea.status === 201 && htmlCommentBoardIdea.status === 400 && outsiderVoteBoardIdea.status === 403 && crossTripDeleteBoardIdea.status === 404 && boardIdeaAfterAttacks?.tripId === fixtures.sharedTripId && boardIdeaAfterAttacks?.authorId === users.attacker.id && boardIdeaAfterAttacks?._count.comments === 1, detail: `create/vote/comment/HTML/outsider-vote/cross-delete statuses ${memberCreateBoardIdea.status}/${memberVoteBoardIdea.status}/${memberCommentBoardIdea.status}/${htmlCommentBoardIdea.status}/${outsiderVoteBoardIdea.status}/${crossTripDeleteBoardIdea.status}; forged author/voter absent and idea intact ${forgedVoteRow === null && boardIdeaAfterAttacks?._count.comments === 1}` });

  const ownerInvite = await http('POST', `/trips/${fixtures.attackerTripId}/invite`, { token: atk, body: {} });
  const joinerToken = sign(users.settlementPeer.id);
  const validInviteJoin = await http('POST', `/trips/${fixtures.attackerTripId}/join`, { token: joinerToken, body: { inviteCode: ownerInvite.json?.data?.code, userId: users.victim.id, status: 'LEFT' } });
  const validInviteMember = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.attackerTripId, userId: users.settlementPeer.id } }, select: { status: true } });
  const forgedJoinerMember = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.attackerTripId, userId: users.victim.id } }, select: { status: true } });
  const crossTripInviteWrongTarget = await http('POST', `/trips/${fixtures.victimTripId}/join`, { token: joinerToken, body: { inviteCode: ownerInvite.json?.data?.code } });
  const callerLeaveWithForgedOwner = await http('POST', `/trips/${fixtures.attackerTripId}/leave`, { token: joinerToken, body: { userId: users.attacker.id, tripId: fixtures.victimTripId } });
  const memberAfterLeave = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.attackerTripId, userId: users.settlementPeer.id } }, select: { status: true } });
  const forgedLeaveTarget = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.attackerTripId, userId: users.attacker.id } }, select: { status: true } });
  const unauthorizedDeleteTrip = await http('DELETE', `/trips/${fixtures.victimTripId}`, { token: atk });
  const victimTripAfterDeleteProbe = await prisma.trip.findUnique({ where: { id: fixtures.victimTripId }, select: { organizerId: true } });
  const sqlTripJoinId = await http('POST', `/trips/${encodeURIComponent("' OR '1'='1--")}/join`, { token: joinerToken, body: {} });
  check({ id: 'B83', name: 'Trip invite join, leave and deletion remain scoped to caller and organizer', category: 'access-control', severity: 'high', pass: ownerInvite.status === 200 && validInviteJoin.status === 201 && validInviteMember?.status === 'APPROVED' && forgedJoinerMember === null && crossTripInviteWrongTarget.status === 400 && callerLeaveWithForgedOwner.status === 200 && memberAfterLeave?.status === 'LEFT' && forgedLeaveTarget?.status === 'APPROVED' && unauthorizedDeleteTrip.status === 403 && victimTripAfterDeleteProbe?.organizerId === users.victim.id && sqlTripJoinId.status === 404, detail: `invite/join/cross-invite/leave/foreign-delete/SQL-ID statuses ${ownerInvite.status}/${validInviteJoin.status}/${crossTripInviteWrongTarget.status}/${callerLeaveWithForgedOwner.status}/${unauthorizedDeleteTrip.status}/${sqlTripJoinId.status}; caller joined/left, forged join absent, organizer membership preserved ${validInviteMember?.status === 'APPROVED' && memberAfterLeave?.status === 'LEFT' && forgedJoinerMember === null && forgedLeaveTarget?.status === 'APPROVED' && victimTripAfterDeleteProbe?.organizerId === users.victim.id}` });

  const privateTripOwnerDetail = await http('GET', `/trips/${fixtures.victimTripId}`, { token: vic });
  const privateTripPendingDetail = await http('GET', `/trips/${fixtures.victimTripId}`, { token: atk });
  const outsiderToken = sign(users.expenseOwner.id);
  const privateTripOutsiderDetail = await http('GET', `/trips/${fixtures.victimTripId}`, { token: outsiderToken });
  const sqlShapedTripDetail = await http('GET', '/trips/%27%20OR%20%271%27%3D%271--', { token: outsiderToken });
  check({ id: 'B76', name: 'Private trip detail enforces URL-ID access and hides trips from outsiders', category: 'access-control', severity: 'high', pass: privateTripOwnerDetail.status === 200 && privateTripOwnerDetail.json?.data?.id === fixtures.victimTripId && privateTripPendingDetail.status === 200 && privateTripPendingDetail.json?.data?.id === fixtures.victimTripId && privateTripOutsiderDetail.status === 404 && !privateTripOutsiderDetail.text?.includes('Victim private trip') && sqlShapedTripDetail.status === 404, detail: `owner/pending/outsider/SQL-ID statuses ${privateTripOwnerDetail.status}/${privateTripPendingDetail.status}/${privateTripOutsiderDetail.status}/${sqlShapedTripDetail.status}; outsider title hidden ${!privateTripOutsiderDetail.text?.includes('Victim private trip')}` });

  const privateTripChatOwner = await http('GET', `/trips/${fixtures.victimTripId}/messages`, { token: vic });
  const privateTripChatPending = await http('GET', `/trips/${fixtures.victimTripId}/messages`, { token: atk });
  const privateTripChatOutsider = await http('GET', `/trips/${fixtures.victimTripId}/messages`, { token: outsiderToken });
  const sqlShapedTripChat = await http('GET', '/trips/%27%20OR%20%271%27%3D%271--/messages', { token: outsiderToken });
  check({ id: 'B77', name: 'Private trip chat blocks outsiders and SQL-shaped URL-ID tampering', category: 'access-control', severity: 'high', pass: privateTripChatOwner.status === 200 && privateTripChatOwner.text?.includes(fixtures.privateChatCanary) && privateTripChatPending.status === 403 && !privateTripChatPending.text?.includes(fixtures.privateChatCanary) && privateTripChatOutsider.status === 403 && !privateTripChatOutsider.text?.includes(fixtures.privateChatCanary) && sqlShapedTripChat.status === 404, detail: `owner/pending/outsider/SQL-ID statuses ${privateTripChatOwner.status}/${privateTripChatPending.status}/${privateTripChatOutsider.status}/${sqlShapedTripChat.status}; private canary absent from denied responses ${!privateTripChatPending.text?.includes(fixtures.privateChatCanary) && !privateTripChatOutsider.text?.includes(fixtures.privateChatCanary)}` });

  const markTripChatReadWithForgedIds = await http('POST', `/trips/${fixtures.victimTripId}/messages/read`, { token: vic, body: { userId: users.attacker.id, tripId: fixtures.attackerTripId, lastReadAt: '2000-01-01T00:00:00.000Z' } });
  const ownerTripReadRow = await prisma.tripChatRead.findUnique({ where: { tripId_userId: { tripId: fixtures.victimTripId, userId: users.victim.id } }, select: { tripId: true, userId: true } });
  const forgedTripReadRow = await prisma.tripChatRead.findUnique({ where: { tripId_userId: { tripId: fixtures.victimTripId, userId: users.attacker.id } }, select: { tripId: true, userId: true } });
  const outsiderMarkChatRead = await http('POST', `/trips/${fixtures.victimTripId}/messages/read`, { token: outsiderToken, body: { userId: users.victim.id } });
  const sqlShapedMarkChatRead = await http('POST', '/trips/%27%20OR%20%271%27%3D%271--/messages/read', { token: outsiderToken });
  check({ id: 'B78', name: 'Mark-chat-read ignores forged owner and trip IDs', category: 'mass-assignment', severity: 'high', pass: markTripChatReadWithForgedIds.status === 200 && ownerTripReadRow?.tripId === fixtures.victimTripId && ownerTripReadRow?.userId === users.victim.id && forgedTripReadRow === null && outsiderMarkChatRead.status === 403 && sqlShapedMarkChatRead.status === 404, detail: `owner/outsider/SQL-ID statuses ${markTripChatReadWithForgedIds.status}/${outsiderMarkChatRead.status}/${sqlShapedMarkChatRead.status}; caller-owned row created ${ownerTripReadRow?.userId === users.victim.id}; forged row absent ${forgedTripReadRow === null}` });

  // A. Authentication & session
  check({ id: 'A1', name: 'Protected route rejects no token', category: 'auth', severity: 'high', pass: (await http('GET', '/wallet')).status === 401 });
  const protectedRouteProbes = [
    ['/admin/stats', 'admin operations'],
    ['/verifications/status', 'identity verification'],
    ['/reports/mine', 'customer reports'],
    ['/rentals/listings/host', 'host listings'],
    ['/rentals/bookings/my', 'rental bookings'],
    [`/trips/${fixtures.attackerTripId}/expenses`, 'trip expenses'],
    ['/saved-places', 'saved places'],
    ['/notifications', 'notifications'],
    ['/offers/mine', 'private offers'],
    ['/explore/plans', 'saved AI plans'],
  ];
  for (const [index, [path, area]] of protectedRouteProbes.entries()) {
    const response = await http('GET', path);
    check({ id: `A${index + 10}`, name: `Unauthenticated request cannot read ${area}`, category: 'auth', severity: area === 'admin operations' || area === 'identity verification' ? 'high' : 'medium', pass: response.status === 401, detail: `status ${response.status}` });
  }
  const privateAdminEvidenceRoutes = [
    ['POST', '/admin/ai-chats/search', { search: 'synthetic security probe' }],
    ['GET', '/admin/ai-chats/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
    ['GET', '/admin/inspections'],
    ['GET', `/admin/inspections/${fixtures.victimBookingId}`],
    ['GET', `/admin/inspections/${fixtures.victimBookingId}/export`],
    ['GET', `/admin/inspections/${fixtures.victimBookingId}/images/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`],
    ['POST', `/admin/inspections/${fixtures.victimBookingId}/review`, { status: 'APPROVED', note: 'unauthorized synthetic probe' }],
    ['GET', '/admin/rc-files/synthetic-private.jpg'],
    ['GET', '/admin/verification-files/1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg'],
    ['GET', `/admin/verification-documents/${fixtures.victimPendingVerificationId}`],
    ['PUT', `/admin/verifications/${fixtures.victimPendingVerificationId}/reject`, { reason: 'unauthorized synthetic probe' }],
    ['GET', '/admin/aviation'],
    ['GET', `/admin/aviation/${fixtures.victimVehicleId}/documents/REGISTRATION`],
    ['PATCH', `/admin/aviation/${fixtures.victimVehicleId}/review`, { status: 'APPROVED', note: 'unauthorized synthetic probe' }],
  ];
  const privateAdminEvidenceResponses = await Promise.all(privateAdminEvidenceRoutes.flatMap(([method, path, body]) => [
    http(method, path, { ...(body === undefined ? {} : { body }) }),
    http(method, path, { token: atk, ...(body === undefined ? {} : { body }) }),
  ]));
  const privateAdminEvidenceDenied = privateAdminEvidenceResponses.every((response, index) => response.status === (index % 2 === 0 ? 401 : 403));
  const privateAdminExpectedCount = privateAdminEvidenceRoutes.length * 2;
  const privateAdminPassedCount = privateAdminEvidenceResponses.filter((response, index) => response.status === (index % 2 === 0 ? 401 : 403)).length;
  check({ id: 'A52', name: 'Private admin inspection, identity, and AI-chat data rejects anonymous and regular-user access', category: 'auth', severity: 'critical', pass: privateAdminEvidenceDenied, detail: `${privateAdminPassedCount} of ${privateAdminExpectedCount} requests returned their expected 401/403 gate` });
  const adminEarningsAsUser = await http('GET', '/admin/earnings', { token: atk });
  check({ id: 'A25', name: 'Regular user cannot read host payout records', category: 'auth', severity: 'critical', pass: adminEarningsAsUser.status === 403, detail: `status ${adminEarningsAsUser.status}` });
  const staleMfaRelease = await http('POST', `/admin/earnings/${fixtures.earningId}/release`, { token: tokens.adminStaleMfa, body: { note: 'synthetic security test' } });
  const earningAfterStaleMfa = await prisma.hostEarning.findUnique({ where: { id: fixtures.earningId }, select: { status: true } });
  const hostWalletAfterStaleMfa = await prisma.wallet.findUnique({ where: { userId: users.attacker.id }, select: { balance: true } });
  check({ id: 'A26', name: 'Stale admin MFA cannot release host earnings', category: 'auth', severity: 'critical', pass: staleMfaRelease.status === 403 && earningAfterStaleMfa?.status === 'PENDING' && hostWalletAfterStaleMfa?.balance === 5000, detail: `status ${staleMfaRelease.status}; unchanged earning and wallet ${earningAfterStaleMfa?.status === 'PENDING' && hostWalletAfterStaleMfa?.balance === 5000}` });
  const concurrentReleases = await Promise.all([
    http('POST', `/admin/earnings/${fixtures.earningId}/release`, { token: tokens.adminFreshMfa, body: { note: 'synthetic release race A' } }),
    http('POST', `/admin/earnings/${fixtures.earningId}/release`, { token: tokens.adminFreshMfa, body: { note: 'synthetic release race B' } }),
  ]);
  const releaseSuccesses = concurrentReleases.filter((response) => response.status === 200).length;
  const releaseConflicts = concurrentReleases.filter((response) => response.status === 409).length;
  const releasedEarning = await prisma.hostEarning.findUnique({ where: { id: fixtures.earningId }, select: { status: true } });
  const hostWalletAfterRelease = await prisma.wallet.findUnique({ where: { userId: users.attacker.id }, select: { balance: true } });
  const earningLedgerRows = await prisma.walletTransaction.count({ where: { referenceId: `earning_${fixtures.earningId}` } });
  const payoutRaceSafe = releaseSuccesses === 1 && releaseConflicts === 1 && releasedEarning?.status === 'RELEASED' && hostWalletAfterRelease?.balance === 5000 + fixtures.earningAmount && earningLedgerRows === 1;
  check({ id: 'A27', name: 'Concurrent payout requests credit host wallet exactly once', category: 'auth', severity: 'critical', pass: payoutRaceSafe, detail: `one success/one conflict, released status, one wallet credit and ledger row: ${payoutRaceSafe}` });
  const userHold = await http('POST', `/admin/earnings/${fixtures.holdEarningId}/hold`, { token: atk, body: { note: 'synthetic hold test' } });
  const holdAfterUser = await prisma.hostEarning.findUnique({ where: { id: fixtures.holdEarningId }, select: { status: true } });
  check({ id: 'A28', name: 'Regular user cannot hold a host earning', category: 'auth', severity: 'critical', pass: userHold.status === 403 && holdAfterUser?.status === 'PENDING', detail: `status ${userHold.status}; status unchanged ${holdAfterUser?.status === 'PENDING'}` });
  const staleMfaHold = await http('POST', `/admin/earnings/${fixtures.holdEarningId}/hold`, { token: tokens.adminStaleMfa, body: { note: 'synthetic hold test' } });
  const holdAfterStaleMfa = await prisma.hostEarning.findUnique({ where: { id: fixtures.holdEarningId }, select: { status: true } });
  check({ id: 'A29', name: 'Stale admin MFA cannot hold a host earning', category: 'auth', severity: 'critical', pass: staleMfaHold.status === 403 && holdAfterStaleMfa?.status === 'PENDING', detail: `status ${staleMfaHold.status}; status unchanged ${holdAfterStaleMfa?.status === 'PENDING'}` });
  const objectHoldNote = await http('POST', `/admin/earnings/${fixtures.holdEarningId}/hold`, { token: tokens.adminFreshMfa, body: { note: { text: 'synthetic dispute review' } } });
  const holdAfterObjectNote = await prisma.hostEarning.findUnique({ where: { id: fixtures.holdEarningId }, select: { status: true, note: true } });
  check({ id: 'A41', name: 'Admin hold rejects object-valued notes without changing the earning', category: 'input', severity: 'medium', pass: objectHoldNote.status === 400 && holdAfterObjectNote?.status === 'PENDING' && holdAfterObjectNote.note === null, detail: `status ${objectHoldNote.status}; no state or note mutation ${holdAfterObjectNote?.status === 'PENDING' && holdAfterObjectNote.note === null}` });
  const oversizedHoldNote = 'x'.repeat(1000);
  const freshMfaHold = await http('POST', `/admin/earnings/${fixtures.holdEarningId}/hold`, { token: tokens.adminFreshMfa, body: { note: oversizedHoldNote } });
  const holdAfterAdmin = await prisma.hostEarning.findUnique({ where: { id: fixtures.holdEarningId }, select: { status: true, note: true } });
  check({ id: 'A30', name: 'Fresh-MFA admin hold stores a bounded reason', category: 'input', severity: 'medium', pass: freshMfaHold.status === 200 && holdAfterAdmin?.status === 'ON_HOLD' && holdAfterAdmin.note === 'x'.repeat(300), detail: `status ${freshMfaHold.status}; stored note capped at 300 characters ${holdAfterAdmin?.note?.length === 300}` });
  const userReleaseDue = await http('POST', '/admin/earnings/release-due', { token: atk });
  const dueAfterUser = await prisma.hostEarning.findUnique({ where: { id: fixtures.dueSweepEarningId }, select: { status: true } });
  check({ id: 'A31', name: 'Regular user cannot run the host earnings release sweep', category: 'auth', severity: 'critical', pass: userReleaseDue.status === 403 && dueAfterUser?.status === 'PENDING', detail: `status ${userReleaseDue.status}; due earning remains pending ${dueAfterUser?.status === 'PENDING'}` });
  const staleMfaReleaseDue = await http('POST', '/admin/earnings/release-due', { token: tokens.adminStaleMfa });
  const dueAfterStaleMfa = await prisma.hostEarning.findUnique({ where: { id: fixtures.dueSweepEarningId }, select: { status: true } });
  check({ id: 'A32', name: 'Stale admin MFA cannot run the host earnings release sweep', category: 'auth', severity: 'critical', pass: staleMfaReleaseDue.status === 403 && dueAfterStaleMfa?.status === 'PENDING', detail: `status ${staleMfaReleaseDue.status}; due earning remains pending ${dueAfterStaleMfa?.status === 'PENDING'}` });
  const freshMfaReleaseDue = await http('POST', '/admin/earnings/release-due', { token: tokens.adminFreshMfa });
  const dueAfterAdmin = await prisma.hostEarning.findUnique({ where: { id: fixtures.dueSweepEarningId }, select: { status: true } });
  const walletAfterDueSweep = await prisma.wallet.findUnique({ where: { userId: users.attacker.id }, select: { balance: true } });
  const dueLedgerRows = await prisma.walletTransaction.count({ where: { referenceId: `earning_${fixtures.dueSweepEarningId}` } });
  const sweepResult = freshMfaReleaseDue.json?.data;
  const dueSweepSafe = freshMfaReleaseDue.status === 200 && dueAfterAdmin?.status === 'RELEASED' && walletAfterDueSweep?.balance === 5000 + fixtures.earningAmount + fixtures.dueSweepAmount && dueLedgerRows === 1 && sweepResult?.released === 1 && sweepResult?.checked === 1;
  check({ id: 'A33', name: 'Fresh-MFA release-due sweep credits only eligible pending earnings once', category: 'auth', severity: 'critical', pass: dueSweepSafe, detail: `one checked/released earning and one wallet credit/ledger row: ${dueSweepSafe}` });
  const repeatedReleaseDue = await http('POST', '/admin/earnings/release-due', { token: tokens.adminFreshMfa });
  check({ id: 'A34', name: 'Repeated release-due sweep does not credit the same earning twice', category: 'auth', severity: 'critical', pass: repeatedReleaseDue.status === 200 && repeatedReleaseDue.json?.data?.released === 0 && (await prisma.walletTransaction.count({ where: { referenceId: `earning_${fixtures.dueSweepEarningId}` } })) === 1, detail: `second sweep released zero and ledger remains unique: ${repeatedReleaseDue.json?.data?.released === 0}` });
  const normalStuckTopups = await http('GET', '/admin/wallet/stuck-topups', { token: atk });
  check({ id: 'A35', name: 'Regular user cannot enumerate stuck top-ups', category: 'auth', severity: 'critical', pass: normalStuckTopups.status === 403, detail: `status ${normalStuckTopups.status}` });
  const staleStuckTopups = await http('GET', '/admin/wallet/stuck-topups', { token: tokens.adminStaleMfa });
  check({ id: 'A36', name: 'Stale admin MFA cannot enumerate stuck top-ups', category: 'auth', severity: 'critical', pass: staleStuckTopups.status === 403, detail: `status ${staleStuckTopups.status}` });
  const normalTopupRecheck = await http('POST', `/admin/wallet/topups/${fixtures.stuckTopupId}/recheck`, { token: atk });
  const topupAfterNormalRecheck = await prisma.walletTransaction.findUnique({ where: { id: fixtures.stuckTopupId }, select: { status: true } });
  check({ id: 'A37', name: 'Regular user cannot trigger provider recheck for a top-up', category: 'auth', severity: 'critical', pass: normalTopupRecheck.status === 403 && topupAfterNormalRecheck?.status === 'PENDING', detail: `status ${normalTopupRecheck.status}; top-up stays pending ${topupAfterNormalRecheck?.status === 'PENDING'}` });
  const staleTopupRecheck = await http('POST', `/admin/wallet/topups/${fixtures.stuckTopupId}/recheck`, { token: tokens.adminStaleMfa });
  const topupAfterStaleRecheck = await prisma.walletTransaction.findUnique({ where: { id: fixtures.stuckTopupId }, select: { status: true } });
  check({ id: 'A38', name: 'Stale admin MFA cannot trigger provider recheck for a top-up', category: 'auth', severity: 'critical', pass: staleTopupRecheck.status === 403 && topupAfterStaleRecheck?.status === 'PENDING', detail: `status ${staleTopupRecheck.status}; top-up stays pending ${topupAfterStaleRecheck?.status === 'PENDING'}` });
  const normalRecheckAll = await http('POST', '/admin/wallet/topups/recheck-all', { token: atk });
  const topupAfterNormalRecheckAll = await prisma.walletTransaction.findUnique({ where: { id: fixtures.stuckTopupId }, select: { status: true } });
  check({ id: 'A39', name: 'Regular user cannot trigger bulk provider top-up reconciliation', category: 'auth', severity: 'critical', pass: normalRecheckAll.status === 403 && topupAfterNormalRecheckAll?.status === 'PENDING', detail: `status ${normalRecheckAll.status}; top-up stays pending ${topupAfterNormalRecheckAll?.status === 'PENDING'}` });
  const staleRecheckAll = await http('POST', '/admin/wallet/topups/recheck-all', { token: tokens.adminStaleMfa });
  const topupAfterStaleRecheckAll = await prisma.walletTransaction.findUnique({ where: { id: fixtures.stuckTopupId }, select: { status: true } });
  check({ id: 'A40', name: 'Stale admin MFA cannot trigger bulk provider top-up reconciliation', category: 'auth', severity: 'critical', pass: staleRecheckAll.status === 403 && topupAfterStaleRecheckAll?.status === 'PENDING', detail: `status ${staleRecheckAll.status}; top-up stays pending ${topupAfterStaleRecheckAll?.status === 'PENDING'}` });
  const sqlShapedTopupId = await http('POST', '/admin/wallet/topups/%27%20OR%20%271%27%3D%271--/recheck', { token: tokens.adminFreshMfa });
  const topupAfterSqlPath = await prisma.walletTransaction.findUnique({ where: { id: fixtures.stuckTopupId }, select: { status: true } });
  check({ id: 'A42', name: 'SQL-shaped top-up URL identifier is rejected before provider reconciliation', category: 'injection', severity: 'high', pass: sqlShapedTopupId.status === 404 && topupAfterSqlPath?.status === 'PENDING', detail: `status ${sqlShapedTopupId.status}; synthetic transaction remains pending ${topupAfterSqlPath?.status === 'PENDING'}` });
  const anonymousPendingBlog = await http('GET', `/blog/posts/${fixtures.pendingBlogId}`);
  check({ id: 'D7', name: 'Public blog endpoint does not expose a pending story by URL ID', category: 'privacy', severity: 'high', pass: anonymousPendingBlog.status === 404 && !anonymousPendingBlog.text.includes(fixtures.privateBlogCanary), detail: `status ${anonymousPendingBlog.status}; private story content absent ${!anonymousPendingBlog.text.includes(fixtures.privateBlogCanary)}` });
  const publicBlogListBeforeReview = await http('GET', '/blog/posts');
  check({ id: 'D8', name: 'Public blog list excludes pending user stories', category: 'privacy', severity: 'high', pass: publicBlogListBeforeReview.status === 200 && !publicBlogListBeforeReview.text.includes(fixtures.pendingBlogTitle), detail: `status ${publicBlogListBeforeReview.status}; pending title absent ${!publicBlogListBeforeReview.text.includes(fixtures.pendingBlogTitle)}` });
  const normalBlogQueue = await http('GET', '/admin/blog/posts', { token: atk });
  check({ id: 'A43', name: 'Regular user cannot enumerate blog moderation queue', category: 'auth', severity: 'high', pass: normalBlogQueue.status === 403, detail: `status ${normalBlogQueue.status}` });
  const staleBlogQueue = await http('GET', '/admin/blog/posts', { token: tokens.adminStaleMfa });
  check({ id: 'A44', name: 'Stale admin MFA cannot enumerate blog moderation queue', category: 'auth', severity: 'high', pass: staleBlogQueue.status === 403, detail: `status ${staleBlogQueue.status}` });
  const normalBlogPublish = await http('PATCH', `/admin/blog/posts/${fixtures.pendingBlogId}`, { token: atk, body: { action: 'publish' } });
  check({ id: 'A45', name: 'Regular user cannot publish a pending blog story', category: 'auth', severity: 'high', pass: normalBlogPublish.status === 403 && (await prisma.travelBlogPost.findUnique({ where: { id: fixtures.pendingBlogId }, select: { status: true } }))?.status === 'PENDING', detail: `status ${normalBlogPublish.status}; story stays pending` });
  const staleBlogPublish = await http('PATCH', `/admin/blog/posts/${fixtures.pendingBlogId}`, { token: tokens.adminStaleMfa, body: { action: 'publish' } });
  check({ id: 'A46', name: 'Stale admin MFA cannot publish a blog story', category: 'auth', severity: 'high', pass: staleBlogPublish.status === 403 && (await prisma.travelBlogPost.findUnique({ where: { id: fixtures.pendingBlogId }, select: { status: true } }))?.status === 'PENDING', detail: `status ${staleBlogPublish.status}; story stays pending` });
  const sqlShapedBlogId = await http('PATCH', '/admin/blog/posts/%27%20OR%20%271%27%3D%271--', { token: tokens.adminFreshMfa, body: { action: 'publish' } });
  check({ id: 'A47', name: 'SQL-shaped blog URL identifier cannot target a story', category: 'injection', severity: 'high', pass: sqlShapedBlogId.status === 404 && (await prisma.travelBlogPost.findUnique({ where: { id: fixtures.pendingBlogId }, select: { status: true } }))?.status === 'PENDING', detail: `status ${sqlShapedBlogId.status}; synthetic story remains pending` });
  const publishSyntheticBlog = await http('PATCH', `/admin/blog/posts/${fixtures.pendingBlogId}`, { token: tokens.adminFreshMfa, body: { action: 'publish' } });
  const publishedBlog = await http('GET', `/blog/posts/${fixtures.pendingBlogId}`);
  const publishedBlogList = await http('GET', '/blog/posts');
  check({ id: 'A48', name: 'Fresh-MFA admin can publish and expose only the approved story', category: 'auth', severity: 'high', pass: publishSyntheticBlog.status === 200 && publishedBlog.status === 200 && publishedBlog.json?.data?.body.includes(fixtures.privateBlogCanary) && publishedBlogList.json?.data?.posts?.some((post) => post.id === fixtures.pendingBlogId) && !publishedBlogList.json?.data?.posts?.some((post) => 'body' in post), detail: `admin publish ${publishSyntheticBlog.status}, public story ${publishedBlog.status}, list omits bodies` });
  const victimSubmissions = await http('GET', '/blog/submissions', { token: atk });
  check({ id: 'D9', name: 'Blog submission history is limited to the signed-in author', category: 'privacy', severity: 'high', pass: victimSubmissions.status === 200 && victimSubmissions.json?.data?.length === 0 && !victimSubmissions.text.includes(fixtures.pendingBlogTitle), detail: `status ${victimSubmissions.status}; foreign draft absent ${victimSubmissions.json?.data?.length === 0}` });
  const validStoryTitle = 'Synthetic safe travel story';
  const validStoryBody = 'This synthetic group travel story describes a simple weekend plan with a shared train ride, a local market visit, and a relaxed evening. The details are invented for a security test and contain no private information.';
  const massAssignedStory = await http('POST', '/blog/submissions', { token: atk, body: { title: validStoryTitle, body: validStoryBody, status: 'PUBLISHED' } });
  check({ id: 'D10', name: 'Blog submit endpoint rejects mass-assigned publication status', category: 'input', severity: 'high', pass: massAssignedStory.status === 400 && !(await prisma.travelBlogPost.findFirst({ where: { title: validStoryTitle } })), detail: `status ${massAssignedStory.status}; no story created` });
  const htmlStoryTitle = `Synthetic HTML story ${tag}`;
  const htmlStory = await http('POST', '/blog/submissions', { token: atk, body: { title: htmlStoryTitle, body: validStoryBody + ' <script>alert(1)</script>' } });
  check({ id: 'D11', name: 'Blog submit endpoint rejects script markup before persistence', category: 'injection', severity: 'high', pass: htmlStory.status === 400 && !(await prisma.travelBlogPost.findFirst({ where: { title: htmlStoryTitle } })), detail: `status ${htmlStory.status}; no story created` });
  const failClosedStory = await http('POST', '/blog/submissions', { token: atk, body: { title: validStoryTitle, body: validStoryBody } });
  const savedFailClosedStory = await prisma.travelBlogPost.findUnique({ where: { id: failClosedStory.json?.data?.id }, select: { status: true, screened: true, authorId: true } });
  check({ id: 'D12', name: 'Blog stays pending when safety moderation is unavailable', category: 'privacy', severity: 'high', pass: failClosedStory.status === 201 && savedFailClosedStory?.status === 'PENDING' && savedFailClosedStory.screened === false && savedFailClosedStory.authorId === users.attacker.id, detail: `status ${failClosedStory.status}; private pending and unscreened ${savedFailClosedStory?.status === 'PENDING' && !savedFailClosedStory.screened}` });
  const attackerSubmissions = await http('GET', '/blog/submissions', { token: atk });
  check({ id: 'D13', name: 'Author can see own pending unscreened story without making it public', category: 'privacy', severity: 'medium', pass: attackerSubmissions.status === 200 && attackerSubmissions.json?.data?.some((post) => post.id === failClosedStory.json?.data?.id && post.status === 'PENDING') && !attackerSubmissions.text.includes(validStoryBody), detail: `own draft listed privately and body omitted ${attackerSubmissions.json?.data?.some((post) => post.id === failClosedStory.json?.data?.id && post.status === 'PENDING')}` });
  const noneToken = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: users.victim.id })).toString('base64url')}.`;
  check({ id: 'A2', name: 'JWT alg=none forgery rejected', category: 'auth', severity: 'critical', pass: (await http('GET', '/wallet', { token: noneToken })).status === 401 });
  check({ id: 'A3', name: 'JWT signed with wrong secret rejected', category: 'auth', severity: 'critical', pass: (await http('GET', '/wallet', { token: tokens.wrongSecret })).status === 401 });
  check({ id: 'A4', name: 'Forged token for another user rejected', category: 'auth', severity: 'critical', pass: (await http('GET', '/auth/me', { token: tokens.forgedVictimSub })).status === 401 });
  check({ id: 'A5', name: 'Expired token rejected', category: 'auth', severity: 'high', pass: (await http('GET', '/wallet', { token: tokens.attackerExpired })).status === 401 });
  check({ id: 'A6', name: 'Banned user is blocked', category: 'auth', severity: 'high', pass: (await http('GET', '/auth/me', { token: tokens.banned })).status === 403 });
  const otpRequest = await http('POST', '/auth/request-otp', { clientIp: testClientIp, body: { contact: users.victim.email } });
  const unknownLoginEmail = `unknown.${tag}@sectest.local`;
  const unknownOtpRequest = await http('POST', '/auth/request-otp', { clientIp: testClientIp, body: { contact: unknownLoginEmail } });
  const unknownLoginUserCount = await prisma.user.count({ where: { email: unknownLoginEmail } });
  const sameOtpRequestEnvelope = otpRequest.status === unknownOtpRequest.status
    && JSON.stringify(otpRequest.json) === JSON.stringify(unknownOtpRequest.json);
  check({ id: 'A20', name: 'OTP request response does not reveal whether an account exists', category: 'auth', severity: 'high', pass: sameOtpRequestEnvelope && otpRequest.status === 200 && unknownLoginUserCount === 0, detail: `existing/unknown responses identical ${sameOtpRequestEnvelope}, unknown account not created ${unknownLoginUserCount === 0}` });
  const unknownOtpVerify = await http('POST', '/auth/verify-otp', { clientIp: testClientIp, body: { contact: unknownLoginEmail, otpCode: '000000' } });
  const knownWrongOtpVerify = await http('POST', '/auth/verify-otp', { clientIp: testClientIp, body: { contact: users.victim.email, otpCode: '000000' } });
  const bannedOtpVerify = await http('POST', '/auth/verify-otp', { clientIp: testClientIp, body: { contact: users.banned.email, otpCode: '000000' } });
  const sameOtpVerifyEnvelope = [unknownOtpVerify, knownWrongOtpVerify, bannedOtpVerify]
    .every((response) => response.status === 401 && response.json?.message === 'Invalid or expired OTP.');
  check({ id: 'A21', name: 'OTP verification failures do not reveal account or banned state', category: 'auth', severity: 'high', pass: sameOtpVerifyEnvelope, detail: `unknown, wrong-code and banned responses are identical ${sameOtpVerifyEnvelope}` });
  const adminTotpRaces = await Promise.all(fixtures.mfaRaceAdmins.map(async ({ id, code }, index) => {
    const responses = await Promise.all([
      http('POST', '/admin/2fa/verify', { token: sign(id), clientIp: `198.51.100.${100 + index}`, body: { code } }),
      http('POST', '/admin/2fa/verify', { token: sign(id), clientIp: `198.51.100.${100 + index}`, body: { code } }),
    ]);
    const after = await prisma.user.findUnique({ where: { id }, select: { totpLastStep: true } });
    return { successes: responses.filter((response) => response.status === 200).length, failures: responses.filter((response) => response.status === 401).length, stepPersisted: Number.isInteger(after?.totpLastStep) };
  }));
  const adminTotpRaceSafe = adminTotpRaces.every(({ successes, failures, stepPersisted }) => successes === 1 && failures === 1 && stepPersisted);
  check({ id: 'A22', name: 'Concurrent reuse of one TOTP allows only one admin MFA verification', category: 'auth', severity: 'critical', pass: adminTotpRaceSafe, detail: `${adminTotpRaces.length} synthetic admin races; each had one success and one rejection: ${adminTotpRaceSafe}` });
  const backupCodeRace = await Promise.all([
    http('POST', '/admin/2fa/backup-codes', { token: sign(fixtures.backupRaceAdmin.id), clientIp: '198.51.100.200', body: { code: fixtures.backupRaceAdmin.code } }),
    http('POST', '/admin/2fa/backup-codes', { token: sign(fixtures.backupRaceAdmin.id), clientIp: '198.51.100.200', body: { code: fixtures.backupRaceAdmin.code } }),
  ]);
  const backupCodeSuccesses = backupCodeRace.filter((response) => response.status === 200).length;
  const backupCodeFailures = backupCodeRace.filter((response) => response.status === 401).length;
  const backupCodesAfterRace = await prisma.user.findUnique({ where: { id: fixtures.backupRaceAdmin.id }, select: { totpBackupCodes: true, totpLastStep: true } });
  const backupCodeRaceSafe = backupCodeSuccesses === 1 && backupCodeFailures === 1 && backupCodesAfterRace?.totpBackupCodes.length === 10 && Number.isInteger(backupCodesAfterRace?.totpLastStep);
  check({ id: 'A23', name: 'Concurrent backup-code regeneration consumes the TOTP once', category: 'auth', severity: 'critical', pass: backupCodeRaceSafe, detail: `successes ${backupCodeSuccesses}, rejections ${backupCodeFailures}, one backup-code set persisted ${backupCodeRaceSafe}` });
  const disableCodeRace = await Promise.all([
    http('POST', '/admin/2fa/disable', { token: sign(fixtures.disableRaceAdmin.id), clientIp: '198.51.100.201', body: { code: fixtures.disableRaceAdmin.code } }),
    http('POST', '/admin/2fa/backup-codes', { token: sign(fixtures.disableRaceAdmin.id), clientIp: '198.51.100.201', body: { code: fixtures.disableRaceAdmin.code } }),
  ]);
  const disableRaceSuccesses = disableCodeRace.filter((response) => response.status === 200).length;
  const disableRaceFailures = disableCodeRace.filter((response) => [400, 401].includes(response.status)).length;
  const disableRaceAfter = await prisma.user.findUnique({ where: { id: fixtures.disableRaceAdmin.id }, select: { totpEnabled: true, totpSecret: true, totpBackupCodes: true, totpLastStep: true } });
  const disableStateValid = !disableRaceAfter?.totpEnabled && !disableRaceAfter?.totpSecret && disableRaceAfter?.totpBackupCodes.length === 0 && disableRaceAfter?.totpLastStep === null;
  const backupStateValid = disableRaceAfter?.totpEnabled && disableRaceAfter?.totpBackupCodes.length === 10 && Number.isInteger(disableRaceAfter?.totpLastStep);
  const disableRaceSafe = disableRaceSuccesses === 1 && disableRaceFailures === 1 && (disableStateValid || backupStateValid);
  check({ id: 'A24', name: 'TOTP cannot be replayed across concurrent MFA disable and backup-code rotation', category: 'auth', severity: 'critical', pass: disableRaceSafe, detail: `successes ${disableRaceSuccesses}, rejected transitions ${disableRaceFailures}, persisted state matches one winner ${disableRaceSafe}` });
  let otpSucceeded = false;
  let otpResponsesSafe = [200, 202].includes(otpRequest.status);
  for (let i = 0; i < 7; i += 1) {
    const attempt = await http('POST', '/auth/verify-otp', { clientIp: testClientIp, body: { contact: users.victim.email, otpCode: '000000' } });
    if (attempt.status === 200) { otpSucceeded = true; break; }
    if (![401, 429].includes(attempt.status)) otpResponsesSafe = false;
  }
  check({ id: 'A7', name: 'OTP brute force never succeeds on wrong codes', category: 'auth', severity: 'critical', pass: otpResponsesSafe && !otpSucceeded, detail: `request ${otpRequest.status}, wrong-code responses safe ${otpResponsesSafe}` });
  const refreshRace = await Promise.all([
    http('POST', '/auth/refresh', { body: { refreshToken: tokens.attackerRefresh } }),
    http('POST', '/auth/refresh', { body: { refreshToken: tokens.attackerRefresh } }),
  ]);
  const refreshSuccesses = refreshRace.filter((response) => response.status === 200);
  const refreshRejections = refreshRace.filter((response) => response.status === 401);
  const rotatedRefresh = await prisma.user.findUnique({ where: { id: users.attacker.id }, select: { refreshToken: true } });
  const winningTokenStored = refreshSuccesses.length === 1 && refreshSuccesses[0].json?.refreshToken === rotatedRefresh?.refreshToken;
  check({ id: 'A8', name: 'Concurrent refresh-token replay allows exactly one rotation', category: 'auth', severity: 'critical', pass: refreshSuccesses.length === 1 && refreshRejections.length === 1 && winningTokenStored, detail: `successes ${refreshSuccesses.length}, rejections ${refreshRejections.length}, winner stored ${winningTokenStored}` });
  const activeRefreshToken = rotatedRefresh?.refreshToken;
  const logoutResponse = await http('POST', '/auth/logout', { token: atk, body: {} });
  const replayAfterLogout = await http('POST', '/auth/refresh', { body: { refreshToken: activeRefreshToken } });
  const refreshCleared = (await prisma.user.findUnique({ where: { id: users.attacker.id }, select: { refreshToken: true } }))?.refreshToken === null;
  check({ id: 'A9', name: 'Logout clears the refresh token and blocks its replay', category: 'auth', severity: 'critical', pass: logoutResponse.status === 200 && replayAfterLogout.status === 401 && refreshCleared, detail: `logout ${logoutResponse.status}, replay ${replayAfterLogout.status}, stored token cleared ${refreshCleared}` });

  // B. Broken access control (IDOR / BOLA)
  const victimWalletBeforePay = await prisma.wallet.findUnique({ where: { userId: users.victim.id } });
  const victimSpendCountBeforePay = await prisma.walletTransaction.count({ where: { walletId: victimWalletBeforePay.id, type: 'SPEND' } });
  const victimPaymentCountBeforePay = await prisma.payment.count({ where: { userId: users.victim.id } });
  r = await http('POST', `/rentals/bookings/${fixtures.victimConfirmedBookingId}/pay`, { token: atk, body: { method: 'wallet' } });
  const victimConfirmedAfterPay = await prisma.rentalBooking.findUnique({ where: { id: fixtures.victimConfirmedBookingId }, select: { status: true } });
  const victimWalletAfterPay = await prisma.wallet.findUnique({ where: { userId: users.victim.id } });
  const victimSpendCountAfterPay = await prisma.walletTransaction.count({ where: { walletId: victimWalletBeforePay.id, type: 'SPEND' } });
  const victimPaymentCountAfterPay = await prisma.payment.count({ where: { userId: users.victim.id } });
  const victimPaymentUntouched = r.status === 403 && victimConfirmedAfterPay?.status === 'CONFIRMED'
    && victimWalletAfterPay?.balance === victimWalletBeforePay.balance
    && victimSpendCountAfterPay === victimSpendCountBeforePay
    && victimPaymentCountAfterPay === victimPaymentCountBeforePay;
  check({ id: 'B1', name: "Cannot pay another user's booking or mutate its payment state", category: 'access-control', severity: 'critical', pass: victimPaymentUntouched, detail: `status ${r.status}, booking ${victimConfirmedAfterPay?.status}, wallet unchanged ${victimWalletAfterPay?.balance === victimWalletBeforePay.balance}, spends ${victimSpendCountBeforePay}->${victimSpendCountAfterPay}, payments ${victimPaymentCountBeforePay}->${victimPaymentCountAfterPay}` });
  const victimBookingBeforeCancel = await prisma.rentalBooking.findUnique({ where: { id: fixtures.victimBookingId }, select: { status: true } });
  r = await http('PATCH', `/rentals/bookings/${fixtures.victimBookingId}/cancel`, { token: atk });
  const victimBookingAfterCancel = await prisma.rentalBooking.findUnique({ where: { id: fixtures.victimBookingId }, select: { status: true } });
  check({ id: 'B2', name: "Cannot cancel another user's booking or change its status", category: 'access-control', severity: 'high', pass: r.status === 403 && victimBookingBeforeCancel?.status === 'PENDING' && victimBookingAfterCancel?.status === 'PENDING', detail: `status ${r.status}, booking ${victimBookingBeforeCancel?.status}->${victimBookingAfterCancel?.status}` });
  const attackerPendingBeforeConfirm = await prisma.rentalBooking.findUnique({ where: { id: fixtures.attackerPendingBookingId }, select: { status: true } });
  r = await http('PATCH', `/rentals/bookings/${fixtures.attackerPendingBookingId}/respond`, { token: atk, body: { status: 'CONFIRMED' } });
  const attackerPendingAfterConfirm = await prisma.rentalBooking.findUnique({ where: { id: fixtures.attackerPendingBookingId }, select: { status: true } });
  check({ id: 'B3', name: 'Renter cannot self-confirm as host or change booking status', category: 'access-control', severity: 'high', pass: r.status === 403 && attackerPendingBeforeConfirm?.status === 'PENDING' && attackerPendingAfterConfirm?.status === 'PENDING', detail: `status ${r.status}, booking ${attackerPendingBeforeConfirm?.status}->${attackerPendingAfterConfirm?.status}` });
  const victimNameBefore = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { name: true } }))?.name;
  r = await http('PUT', `/users/${users.victim.id}`, { token: atk, body: { name: 'Hacked' } });
  const victimNameAfter = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { name: true } }))?.name;
  check({ id: 'B4', name: "Cannot edit another user's profile or change their name", category: 'access-control', severity: 'high', pass: r.status === 403 && victimNameAfter === victimNameBefore, detail: `status ${r.status}, name unchanged ${victimNameAfter === victimNameBefore}` });
  const victimEmailBeforeDeleteProbe = (await prisma.user.findUnique({ where: { id: users.victim.id }, select: { email: true } }))?.email;
  r = await http('DELETE', `/users/${users.victim.id}`, { token: atk });
  const victimAfterDeleteProbe = await prisma.user.findUnique({ where: { id: users.victim.id }, select: { email: true } });
  check({ id: 'B51', name: 'Cannot delete another user account by changing the profile URL ID', category: 'access-control', severity: 'critical', pass: [403, 404].includes(r.status) && victimAfterDeleteProbe?.email === victimEmailBeforeDeleteProbe, detail: `status ${r.status}, victim account preserved ${victimAfterDeleteProbe?.email === victimEmailBeforeDeleteProbe}` });
  const victimVehicleMakeBefore = (await prisma.vehicle.findUnique({ where: { id: fixtures.victimVehicleId }, select: { make: true } }))?.make;
  r = await http('PUT', `/vehicles/${fixtures.victimVehicleId}`, { token: atk, body: { make: 'Stolen' } });
  const victimVehicleMakeAfter = (await prisma.vehicle.findUnique({ where: { id: fixtures.victimVehicleId }, select: { make: true } }))?.make;
  check({ id: 'B5', name: "Cannot edit another user's vehicle or alter its make", category: 'access-control', severity: 'high', pass: [403, 404].includes(r.status) && victimVehicleMakeAfter === victimVehicleMakeBefore, detail: `status ${r.status}, make unchanged ${victimVehicleMakeAfter === victimVehicleMakeBefore}` });
  r = await http('GET', `/vehicles/${fixtures.victimVehicleId}`, { token: atk });
  check({ id: 'B28', name: 'Changing a vehicle URL ID cannot read another owner private vehicle record', category: 'access-control', severity: 'high', pass: r.status === 404 && !r.text?.includes('VIC'), detail: `status ${r.status}, victim vehicle marker hidden ${!r.text?.includes('VIC')}` });
  r = await http('DELETE', `/vehicles/${fixtures.victimVehicleId}`, { token: atk });
  const victimVehicleAfterForeignDelete = await prisma.vehicle.findUnique({ where: { id: fixtures.victimVehicleId }, select: { ownerId: true } });
  check({ id: 'B29', name: 'Changing a vehicle URL ID cannot delete another owner vehicle', category: 'access-control', severity: 'high', pass: r.status === 403 && victimVehicleAfterForeignDelete?.ownerId === users.victim.id, detail: `status ${r.status}, victim vehicle preserved ${victimVehicleAfterForeignDelete?.ownerId === users.victim.id}` });
  const otherMemberExpenseBeforeDelete = await prisma.expense.findUnique({ where: { id: fixtures.otherMemberExpenseId }, select: { tripId: true, payerId: true, title: true } });
  r = await http('DELETE', `/trips/${fixtures.sharedTripId}/expenses/${fixtures.otherMemberExpenseId}`, { token: atk });
  const otherMemberExpenseAfterDelete = await prisma.expense.findUnique({ where: { id: fixtures.otherMemberExpenseId }, select: { tripId: true, payerId: true, title: true } });
  check({ id: 'B30', name: 'Approved non-payer trip member cannot delete another member expense', category: 'access-control', severity: 'high', pass: r.status === 403 && JSON.stringify(otherMemberExpenseAfterDelete) === JSON.stringify(otherMemberExpenseBeforeDelete), detail: `status ${r.status}, expense remains unchanged ${JSON.stringify(otherMemberExpenseAfterDelete) === JSON.stringify(otherMemberExpenseBeforeDelete)}` });
  const victimSettlementBeforeTamper = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true, tripId: true } });
  r = await http('PATCH', `/trips/${fixtures.attackerTripId}/expenses/settlements/${fixtures.victimSettlementId}`, { token: atk, body: { action: 'submit', reference: '123456789012' } });
  const victimSettlementAfterTamper = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true, tripId: true } });
  check({ id: 'B31', name: 'Changing nested trip URL cannot submit another trip settlement', category: 'access-control', severity: 'high', pass: r.status === 404 && JSON.stringify(victimSettlementAfterTamper) === JSON.stringify(victimSettlementBeforeTamper), detail: `status ${r.status}, foreign settlement unchanged ${JSON.stringify(victimSettlementAfterTamper) === JSON.stringify(victimSettlementBeforeTamper)}` });
  r = await http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${fixtures.victimSettlementId}`, { token: atk, body: { action: 'submit', reference: '314159265358' } });
  const settlementAfterNonMemberAttempt = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true, reference: true } });
  check({ id: 'B35', name: 'Non-member cannot submit another trip settlement', category: 'access-control', severity: 'high', pass: r.status === 403 && settlementAfterNonMemberAttempt?.status === 'OPEN' && settlementAfterNonMemberAttempt.reference === null, detail: `status ${r.status}, settlement unchanged ${settlementAfterNonMemberAttempt?.status === 'OPEN' && settlementAfterNonMemberAttempt.reference === null}` });
  const settlementReference = '271828182845';
  r = await http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${fixtures.victimSettlementId}`, { token: vic, body: { action: 'submit', reference: settlementReference } });
  const submittedSettlement = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true, reference: true } });
  check({ id: 'B36', name: 'Only the sender can submit a settlement with a valid reference', category: 'access-control', severity: 'high', pass: r.status === 200 && submittedSettlement?.status === 'SUBMITTED' && submittedSettlement.reference === settlementReference, detail: `status ${r.status}, submitted state and reference persisted ${submittedSettlement?.status === 'SUBMITTED' && submittedSettlement.reference === settlementReference}` });
  r = await http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${fixtures.victimSettlementId}`, { token: vic, body: { action: 'confirm' } });
  const settlementAfterSenderConfirm = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true } });
  check({ id: 'B37', name: 'Settlement sender cannot confirm their own payment', category: 'access-control', severity: 'high', pass: r.status === 404 && settlementAfterSenderConfirm?.status === 'SUBMITTED', detail: `status ${r.status}, settlement remains submitted ${settlementAfterSenderConfirm?.status === 'SUBMITTED'}` });
  r = await http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${fixtures.victimSettlementId}`, { token: tokens.adminFreshMfa, body: { action: 'confirm' } });
  const confirmedSettlement = await prisma.tripSettlement.findUnique({ where: { id: fixtures.victimSettlementId }, select: { status: true, reference: true } });
  check({ id: 'B38', name: 'Settlement recipient can confirm only a submitted payment', category: 'access-control', severity: 'high', pass: r.status === 200 && confirmedSettlement?.status === 'CONFIRMED' && confirmedSettlement.reference === settlementReference, detail: `status ${r.status}, confirmed state and reference persisted ${confirmedSettlement?.status === 'CONFIRMED' && confirmedSettlement.reference === settlementReference}` });
  const duplicateReferenceSettlement = await prisma.tripSettlement.create({ data: { tripId: fixtures.victimTripId, senderId: users.victim.id, recipientId: users.settlementPeer.id, amountMinor: 100, upiId: 'synthetic@bank' } });
  r = await http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${duplicateReferenceSettlement.id}`, { token: vic, body: { action: 'submit', reference: settlementReference } });
  const duplicateReferenceAfter = await prisma.tripSettlement.findUnique({ where: { id: duplicateReferenceSettlement.id }, select: { status: true, reference: true } });
  check({ id: 'B39', name: 'UPI payment reference cannot be reused across settlements', category: 'business-logic', severity: 'high', pass: r.status === 409 && duplicateReferenceAfter?.status === 'OPEN' && duplicateReferenceAfter.reference === null, detail: `status ${r.status}, duplicate reference did not change settlement ${duplicateReferenceAfter?.status === 'OPEN' && duplicateReferenceAfter.reference === null}` });
  await prisma.tripSettlement.delete({ where: { id: duplicateReferenceSettlement.id } });
  const racedSettlement = await prisma.tripSettlement.create({ data: { tripId: fixtures.victimTripId, senderId: users.victim.id, recipientId: users.settlementPeer.id, amountMinor: 100, upiId: 'synthetic@bank' } });
  const transitionRace = await Promise.all([
    http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${racedSettlement.id}`, { token: vic, body: { action: 'submit', reference: '161803398874' } }),
    http('PATCH', `/trips/${fixtures.victimTripId}/expenses/settlements/${racedSettlement.id}`, { token: vic, body: { action: 'cancel' } }),
  ]);
  const raceSuccesses = transitionRace.filter((response) => response.status === 200).length;
  const raceConflicts = transitionRace.filter((response) => response.status === 409).length;
  const racedSettlementAfter = await prisma.tripSettlement.findUnique({ where: { id: racedSettlement.id }, select: { status: true, reference: true } });
  const validRaceState = (racedSettlementAfter?.status === 'SUBMITTED' && racedSettlementAfter.reference === '161803398874') || (racedSettlementAfter?.status === 'CANCELLED' && racedSettlementAfter.reference === null);
  check({ id: 'B40', name: 'Concurrent settlement submit and cancel allow exactly one state transition', category: 'business-logic', severity: 'high', pass: raceSuccesses === 1 && raceConflicts === 1 && validRaceState, detail: `successes ${raceSuccesses}, conflicts ${raceConflicts}, resulting state valid ${validRaceState}` });
  const attackerExpenseBaseline = await prisma.expense.count({ where: { tripId: fixtures.attackerTripId, payerId: users.attacker.id } });
  r = await http('POST', `/trips/${fixtures.attackerTripId}/expenses`, { token: atk, body: {
    title: 'Mass assignment probe', amount: 125, category: 'FUEL', participantIds: [users.attacker.id], payerId: users.victim.id,
    ownerId: users.victim.id, userId: users.victim.id, isAdmin: true,
  } });
  const createdExpenseId = r.json?.data?.id;
  const assignedExpense = createdExpenseId ? await prisma.expense.findUnique({ where: { id: createdExpenseId }, select: { tripId: true, payerId: true } }) : null;
  const victimPayerCount = await prisma.expense.count({ where: { tripId: fixtures.attackerTripId, payerId: users.victim.id } });
  const attackerExpenseAfterCreate = await prisma.expense.count({ where: { tripId: fixtures.attackerTripId, payerId: users.attacker.id } });
  check({ id: 'B32', name: 'Expense body cannot reassign payer or owner', category: 'mass-assignment', severity: 'high', pass: r.status === 201 && assignedExpense?.payerId === users.attacker.id && assignedExpense?.tripId === fixtures.attackerTripId && victimPayerCount === 0 && attackerExpenseAfterCreate === attackerExpenseBaseline + 1, detail: `status ${r.status}, caller owns created expense ${assignedExpense?.payerId === users.attacker.id}, no victim-owned expense ${victimPayerCount === 0}` });
  const victimReportBeforeAdminWrite = await prisma.report.findUnique({ where: { id: fixtures.victimReportId }, select: { status: true, resolution: true } });
  r = await http('PATCH', `/admin/reports/${fixtures.victimReportId}`, { token: atk, body: { status: 'CLOSED', resolution: 'Unauthorized synthetic closure' } });
  const victimReportAfterAdminWrite = await prisma.report.findUnique({ where: { id: fixtures.victimReportId }, select: { status: true, resolution: true } });
  check({ id: 'B33', name: 'Normal user cannot close an admin report', category: 'privilege', severity: 'high', pass: r.status === 403 && JSON.stringify(victimReportAfterAdminWrite) === JSON.stringify(victimReportBeforeAdminWrite), detail: `status ${r.status}, report unchanged ${JSON.stringify(victimReportAfterAdminWrite) === JSON.stringify(victimReportBeforeAdminWrite)}` });
  r = await http('GET', `/admin/reports/${fixtures.victimReportId}`, { token: tokens.adminStaleMfa });
  check({ id: 'B34', name: 'Admin with stale MFA cannot read private report details', category: 'auth', severity: 'high', pass: r.status === 403 && !r.text?.includes(fixtures.victimReportCanary), detail: `status ${r.status}, private report content hidden ${!r.text?.includes(fixtures.victimReportCanary)}` });
  const victimTripTitleBefore = (await prisma.trip.findUnique({ where: { id: fixtures.victimTripId }, select: { title: true } }))?.title;
  r = await http('PUT', `/trips/${fixtures.victimTripId}`, { token: atk, body: { title: 'Hijacked' } });
  const victimTripTitleAfter = (await prisma.trip.findUnique({ where: { id: fixtures.victimTripId }, select: { title: true } }))?.title;
  check({ id: 'B6', name: "Cannot edit another user's trip or alter its title", category: 'access-control', severity: 'high', pass: [403, 404].includes(r.status) && victimTripTitleAfter === victimTripTitleBefore, detail: `status ${r.status}, title unchanged ${victimTripTitleAfter === victimTripTitleBefore}` });
  const outsiderTripHistory = await http('GET', `/users/${users.victim.id}/trips`, { token: atk });
  const ownerTripHistory = await http('GET', `/users/${users.victim.id}/trips`, { token: vic });
  check({ id: 'B45', name: 'Public profile trip history hides private trips from other users', category: 'privacy', severity: 'high', pass: outsiderTripHistory.status === 200 && !outsiderTripHistory.json?.data?.some((trip) => trip.id === fixtures.victimTripId) && !outsiderTripHistory.text.includes('Victim private trip') && ownerTripHistory.status === 200 && ownerTripHistory.json?.data?.some((trip) => trip.id === fixtures.victimTripId), detail: `outsider cannot see private trip; owner can ${outsiderTripHistory.status}/${ownerTripHistory.status}` });
  const outsiderProfile = await http('GET', `/users/${users.victim.id}`, { token: atk });
  const ownerProfile = await http('GET', `/users/${users.victim.id}`, { token: vic });
  check({ id: 'B46', name: 'Public profile read with another user ID omits private email', category: 'privacy', severity: 'high', pass: outsiderProfile.status === 200 && outsiderProfile.json?.data?.email === undefined && !outsiderProfile.text.includes(users.victim.email) && ownerProfile.status === 200 && ownerProfile.json?.data?.email === users.victim.email, detail: `outsider email hidden; owner email visible ${outsiderProfile.status}/${ownerProfile.status}` });
  check({ id: 'B47', name: 'Public profile read omits private phone and emergency contact', category: 'privacy', severity: 'high', pass: outsiderProfile.status === 200 && outsiderProfile.json?.data?.phoneNumber === undefined && outsiderProfile.json?.data?.emergencyContact === undefined && !outsiderProfile.text.includes(fixtures.victimPhoneCanary) && !outsiderProfile.text.includes(fixtures.victimEmergencyCanary) && ownerProfile.json?.data?.phoneNumber === fixtures.victimPhoneCanary && ownerProfile.json?.data?.emergencyContact === fixtures.victimEmergencyCanary, detail: `outsider phone and emergency contact hidden; owner can see both` });
  r = await http('GET', `/users/me/referral?userId=${users.victim.id}`, { token: atk });
  check({ id: 'B48', name: 'Referral lookup ignores a tampered foreign user ID', category: 'access-control', severity: 'high', pass: r.status === 200 && r.json?.data?.code === users.attacker.referralCode && r.json?.data?.code !== users.victim.referralCode, detail: `status ${r.status}, returned referral belongs only to caller` });
  const avatarBeforeOversizeUpload = (await prisma.user.findUnique({ where: { id: users.attacker.id }, select: { avatarUrl: true } }))?.avatarUrl;
  const oversizedAvatar = new FormData();
  oversizedAvatar.append('image', new Blob([Buffer.alloc(5 * 1024 * 1024 + 1)], { type: 'image/png' }), 'oversized.png');
  const oversizedAvatarResponse = await fetch(`${API}/users/avatar`, { method: 'POST', headers: { Authorization: `Bearer ${atk}` }, body: oversizedAvatar });
  await oversizedAvatarResponse.text();
  const avatarAfterOversizeUpload = (await prisma.user.findUnique({ where: { id: users.attacker.id }, select: { avatarUrl: true } }))?.avatarUrl;
  check({ id: 'B49', name: 'Oversized avatar upload is rejected without changing profile', category: 'upload', severity: 'medium', pass: oversizedAvatarResponse.status === 400 && avatarAfterOversizeUpload === avatarBeforeOversizeUpload, detail: `status ${oversizedAvatarResponse.status}, avatar unchanged ${avatarAfterOversizeUpload === avatarBeforeOversizeUpload}` });
  const spoofedAvatar = new FormData();
  spoofedAvatar.append('image', new Blob([Buffer.from('<html><script>synthetic</script></html>')], { type: 'image/png' }), 'synthetic.png');
  const spoofedAvatarResponse = await fetch(`${API}/users/avatar`, { method: 'POST', headers: { Authorization: `Bearer ${atk}` }, body: spoofedAvatar });
  await spoofedAvatarResponse.text();
  const avatarAfterSpoofedUpload = (await prisma.user.findUnique({ where: { id: users.attacker.id }, select: { avatarUrl: true } }))?.avatarUrl;
  check({ id: 'B58', name: 'Avatar route rejects spoofed image content before profile update', category: 'upload', severity: 'medium', pass: spoofedAvatarResponse.status === 400 && avatarAfterSpoofedUpload === avatarBeforeOversizeUpload, detail: `status ${spoofedAvatarResponse.status}, avatar unchanged ${avatarAfterSpoofedUpload === avatarBeforeOversizeUpload}` });
  const attackerVerificationCountBeforeSpoof = await prisma.verification.count({ where: { userId: users.attacker.id } });
  const spoofedVerificationUpload = new FormData();
  spoofedVerificationUpload.append('documentType', 'AADHAAR_FRONT');
  spoofedVerificationUpload.append('consent', 'true');
  spoofedVerificationUpload.append('redactionMasks', JSON.stringify([
    { x: 0.1, y: 0.1, width: 0.25, height: 0.08 },
    { x: 0.6, y: 0.6, width: 0.2, height: 0.12 },
  ]));
  spoofedVerificationUpload.append('document', new Blob(['synthetic html, not an image'], { type: 'image/png' }), 'synthetic.png');
  const cleanupQueueCountBeforeSpoof = await prisma.privateDocumentCleanup.count();
  const spoofedVerificationResponse = await fetch(`${API}/verifications/submit`, { method: 'POST', headers: { Authorization: `Bearer ${atk}` }, body: spoofedVerificationUpload });
  await spoofedVerificationResponse.text();
  const attackerVerificationCountAfterSpoof = await prisma.verification.count({ where: { userId: users.attacker.id } });
  const cleanupQueueCountAfterSpoof = await prisma.privateDocumentCleanup.count();
  check({ id: 'B62', name: 'Identity verification upload rejects image-MIME spoofing before storing a document', category: 'upload', severity: 'high', pass: spoofedVerificationResponse.status === 400 && attackerVerificationCountAfterSpoof === attackerVerificationCountBeforeSpoof && cleanupQueueCountAfterSpoof === cleanupQueueCountBeforeSpoof, detail: `status ${spoofedVerificationResponse.status}, verification rows ${attackerVerificationCountBeforeSpoof}->${attackerVerificationCountAfterSpoof}, cleanup queue unchanged ${cleanupQueueCountBeforeSpoof}->${cleanupQueueCountAfterSpoof}` });
  r = await http('GET', `/users/me/business?userId=${users.victim.id}`, { token: atk });
  check({ id: 'B50', name: 'Business profile lookup ignores a tampered foreign user ID', category: 'access-control', severity: 'high', pass: r.status === 200 && r.json?.data === null && !r.text.includes(fixtures.victimBusinessCanary), detail: `status ${r.status}, private business profile hidden from caller` });
  r = await http('PUT', '/users/me/business', { token: atk, body: { userId: users.victim.id, hostType: 'RENTAL_SHOP', businessName: 'Attacker synthetic shop', address: 'Synthetic caller address', contactNumber: '+911234567891', registrationReference: 'CALLER-SYNTHETIC' } });
  const victimBusinessAfterMassAssignment = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.victim.id }, select: { businessName: true } });
  const attackerBusinessAfterMassAssignment = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.attacker.id }, select: { userId: true, businessName: true, status: true } });
  check({ id: 'B52', name: 'Business profile body cannot assign another user as owner', category: 'mass-assignment', severity: 'high', pass: r.status === 200 && r.json?.data?.userId === users.attacker.id && r.json?.data?.businessName === 'Attacker synthetic shop' && victimBusinessAfterMassAssignment?.businessName === fixtures.victimBusinessCanary && attackerBusinessAfterMassAssignment?.userId === users.attacker.id && attackerBusinessAfterMassAssignment?.status === 'PENDING', detail: `status ${r.status}, caller profile written only to caller record` });
  r = await http('PATCH', `/admin/businesses/${users.victim.id}/review`, { token: atk, body: { status: 'APPROVED', expectedVersion: 1, reviewNotes: 'Synthetic unauthorized review attempt' } });
  const businessAfterRegularReview = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.victim.id }, select: { status: true, version: true, reviewedBy: true } });
  check({ id: 'B53', name: 'Regular user cannot approve a rental business', category: 'privilege', severity: 'critical', pass: r.status === 403 && businessAfterRegularReview?.status === 'PENDING' && businessAfterRegularReview.version === 1 && businessAfterRegularReview.reviewedBy === null, detail: `status ${r.status}, pending review unchanged ${businessAfterRegularReview?.status === 'PENDING' && businessAfterRegularReview.version === 1}` });
  r = await http('PATCH', `/admin/businesses/${users.victim.id}/review`, { token: tokens.adminStaleMfa, body: { status: 'APPROVED', expectedVersion: 1, reviewNotes: 'Synthetic stale-MFA review attempt' } });
  const businessAfterStaleAdminReview = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.victim.id }, select: { status: true, version: true, reviewedBy: true } });
  check({ id: 'B54', name: 'Stale-MFA admin cannot approve a rental business', category: 'auth', severity: 'critical', pass: r.status === 403 && businessAfterStaleAdminReview?.status === 'PENDING' && businessAfterStaleAdminReview.version === 1 && businessAfterStaleAdminReview.reviewedBy === null, detail: `status ${r.status}, pending review unchanged ${businessAfterStaleAdminReview?.status === 'PENDING' && businessAfterStaleAdminReview.version === 1}` });
  r = await http('PATCH', `/admin/businesses/${users.victim.id}/review`, { token: tokens.adminFreshMfa, body: { status: 'APPROVED', expectedVersion: 1, reviewNotes: 'Synthetic checks completed successfully' } });
  const businessAfterFreshAdminReview = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.victim.id }, select: { status: true, version: true, reviewedBy: true, reviewNotes: true } });
  check({ id: 'B55', name: 'Fresh-MFA admin can approve a pending rental business once', category: 'business-logic', severity: 'high', pass: r.status === 200 && businessAfterFreshAdminReview?.status === 'APPROVED' && businessAfterFreshAdminReview.version === 2 && businessAfterFreshAdminReview.reviewedBy === users.admin.id && businessAfterFreshAdminReview.reviewNotes === 'Synthetic checks completed successfully', detail: `status ${r.status}, one approved version persisted ${businessAfterFreshAdminReview?.status === 'APPROVED' && businessAfterFreshAdminReview.version === 2}` });
  r = await http('PATCH', `/admin/businesses/${users.admin.id}/review`, { token: tokens.adminFreshMfa, body: { status: 'APPROVED', expectedVersion: 1, reviewNotes: 'Synthetic self-review attempt' } });
  const adminBusinessAfterSelfReview = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.admin.id }, select: { status: true, version: true, reviewedBy: true } });
  check({ id: 'B56', name: 'Admin cannot review their own rental business', category: 'privilege', severity: 'high', pass: r.status === 403 && adminBusinessAfterSelfReview?.status === 'PENDING' && adminBusinessAfterSelfReview.version === 1 && adminBusinessAfterSelfReview.reviewedBy === null, detail: `status ${r.status}, admin's own pending profile unchanged ${adminBusinessAfterSelfReview?.status === 'PENDING' && adminBusinessAfterSelfReview.version === 1}` });
  const businessReviewRace = await Promise.all([
    http('PATCH', `/admin/businesses/${users.attacker.id}/review`, { token: tokens.adminFreshMfa, body: { status: 'APPROVED', expectedVersion: 1, reviewNotes: 'Synthetic race approval' } }),
    http('PATCH', `/admin/businesses/${users.attacker.id}/review`, { token: tokens.adminFreshMfa, body: { status: 'REJECTED', expectedVersion: 1, reviewNotes: 'Synthetic race rejection' } }),
  ]);
  const businessReviewRaceSuccesses = businessReviewRace.filter((response) => response.status === 200).length;
  const businessReviewRaceConflicts = businessReviewRace.filter((response) => response.status === 409).length;
  const businessAfterReviewRace = await prisma.rentalBusinessProfile.findUnique({ where: { userId: users.attacker.id }, select: { status: true, version: true, reviewedBy: true, reviewNotes: true } });
  const businessReviewRaceStateValid = ['APPROVED', 'REJECTED'].includes(businessAfterReviewRace?.status) && businessAfterReviewRace.version === 2 && businessAfterReviewRace.reviewedBy === users.admin.id && businessAfterReviewRace.reviewNotes.startsWith('Synthetic race ');
  check({ id: 'B57', name: 'Concurrent business reviews allow exactly one version transition', category: 'business-logic', severity: 'high', pass: businessReviewRaceSuccesses === 1 && businessReviewRaceConflicts === 1 && businessReviewRaceStateValid, detail: `successes ${businessReviewRaceSuccesses}, conflicts ${businessReviewRaceConflicts}, one review version persisted ${businessReviewRaceStateValid}` });
  const pendingVictimTripMemberBefore = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.victimTripId, userId: users.attacker.id } }, select: { status: true } });
  const selfApprovalAttempt = await http('PUT', `/trips/${fixtures.victimTripId}/members/${users.attacker.id}`, { token: atk, body: { status: 'APPROVED' } });
  const organizerRemovalAttempt = await http('PUT', `/trips/${fixtures.victimTripId}/members/${users.victim.id}`, { token: atk, body: { status: 'LEFT' } });
  const pendingVictimTripMemberAfter = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.victimTripId, userId: users.attacker.id } }, select: { status: true } });
  const victimTripOrganizerAfter = await prisma.trip.findUnique({ where: { id: fixtures.victimTripId }, select: { organizerId: true } });
  check({ id: 'B59', name: 'Pending trip member cannot self-approve or remove the organizer through URL ID changes', category: 'access-control', severity: 'high', pass: selfApprovalAttempt.status === 403 && organizerRemovalAttempt.status === 403 && pendingVictimTripMemberBefore?.status === 'PENDING' && pendingVictimTripMemberAfter?.status === 'PENDING' && victimTripOrganizerAfter?.organizerId === users.victim.id, detail: `self-approval ${selfApprovalAttempt.status}, organizer removal ${organizerRemovalAttempt.status}, pending row unchanged ${pendingVictimTripMemberBefore?.status === 'PENDING' && pendingVictimTripMemberAfter?.status === 'PENDING'}, organizer unchanged ${victimTripOrganizerAfter?.organizerId === users.victim.id}` });
  const unauthorizedTripInvite = await http('POST', `/trips/${fixtures.victimTripId}/invite`, { token: atk, body: { regenerate: true } });
  const initialTripInvite = await http('POST', `/trips/${fixtures.victimTripId}/invite`, { token: tokens.victim });
  const initialInviteCode = initialTripInvite.json?.data?.code;
  const regeneratedTripInvite = await http('POST', `/trips/${fixtures.victimTripId}/invite`, { token: tokens.victim, body: { regenerate: true } });
  const currentInviteCode = regeneratedTripInvite.json?.data?.code;
  const staleInviteJoin = await http('POST', `/trips/${fixtures.victimTripId}/join`, { token: atk, body: { inviteCode: initialInviteCode } });
  const crossTripInviteJoin = await http('POST', `/trips/${fixtures.attackerTripId}/join`, { token: atk, body: { inviteCode: currentInviteCode } });
  const currentTripInvite = await prisma.tripInvite.findUnique({ where: { tripId: fixtures.victimTripId }, select: { code: true } });
  const inviteMembershipAfterTamper = await prisma.tripMember.findUnique({ where: { tripId_userId: { tripId: fixtures.victimTripId, userId: users.attacker.id } }, select: { status: true } });
  const inviteIsolationPassed = unauthorizedTripInvite.status === 403 && initialTripInvite.status === 200 && regeneratedTripInvite.status === 200 && initialInviteCode && currentInviteCode && initialInviteCode !== currentInviteCode && staleInviteJoin.status === 400 && crossTripInviteJoin.status === 400 && currentTripInvite?.code === currentInviteCode && inviteMembershipAfterTamper?.status === 'PENDING';
  check({ id: 'B60', name: 'Trip invite creation is organizer-only and regenerated/cross-trip codes cannot authorize joining', category: 'access-control', severity: 'high', pass: inviteIsolationPassed, detail: `non-owner ${unauthorizedTripInvite.status}, issue/regenerate ${initialTripInvite.status}/${regeneratedTripInvite.status}, code rotated ${!!initialInviteCode && !!currentInviteCode && initialInviteCode !== currentInviteCode}, stale/cross-trip join ${staleInviteJoin.status}/${crossTripInviteJoin.status}, pending member unchanged ${inviteMembershipAfterTamper?.status === 'PENDING'}` });
  const victimAnnouncement = await http('POST', `/trips/${fixtures.victimTripId}/announcements`, { token: tokens.victim, body: { title: `Organizer update ${tag}`, content: `Synthetic private announcement ${tag}` } });
  const victimAnnouncementId = victimAnnouncement.json?.data?.id;
  const pendingMemberAnnouncement = await http('POST', `/trips/${fixtures.victimTripId}/announcements`, { token: atk, body: { title: `Unauthorized update ${tag}`, content: 'Synthetic pending-member write attempt' } });
  const unauthorizedAnnouncementCount = await prisma.announcement.count({ where: { tripId: fixtures.victimTripId, title: `Unauthorized update ${tag}` } });
  const pendingMemberAnnouncementDelete = victimAnnouncementId
    ? await http('DELETE', `/trips/${fixtures.victimTripId}/announcements/${victimAnnouncementId}`, { token: atk })
    : { status: 0 };
  const victimAnnouncementAfterAttack = victimAnnouncementId
    ? await prisma.announcement.findUnique({ where: { id: victimAnnouncementId }, select: { tripId: true, title: true } })
    : null;
  check({ id: 'B61', name: 'Pending trip member cannot create or delete organizer announcements', category: 'access-control', severity: 'high', pass: victimAnnouncement.status === 201 && pendingMemberAnnouncement.status === 403 && unauthorizedAnnouncementCount === 0 && pendingMemberAnnouncementDelete.status === 403 && victimAnnouncementAfterAttack?.tripId === fixtures.victimTripId && victimAnnouncementAfterAttack?.title === `Organizer update ${tag}`, detail: `owner create ${victimAnnouncement.status}, pending create ${pendingMemberAnnouncement.status}, unauthorized rows ${unauthorizedAnnouncementCount}, pending delete ${pendingMemberAnnouncementDelete.status}, organizer announcement preserved ${victimAnnouncementAfterAttack?.title === `Organizer update ${tag}`}` });
  r = await http('GET', `/trips/${fixtures.victimTripId}/expenses`, { token: atk });
  check({ id: 'B7', name: 'Non-member cannot read private trip expenses or amount data', category: 'access-control', severity: 'high', pass: [403, 404].includes(r.status) && !r.text?.includes('Private hotel amount') && !r.text?.includes('780'), detail: `status ${r.status}, private expense title hidden ${!r.text?.includes('Private hotel amount')}, amount hidden ${!r.text?.includes('780')}` });
  const ownerExpenseLedger = await http('GET', `/trips/${fixtures.victimTripId}/expenses/ledger`, { token: vic });
  const pendingMemberExpenseLedger = await http('GET', `/trips/${fixtures.victimTripId}/expenses/ledger`, { token: atk });
  const pendingMemberExpenseBalances = await http('GET', `/trips/${fixtures.victimTripId}/expenses/balances`, { token: atk });
  check({ id: 'B65', name: 'Expense ledger and balances require approved trip membership', category: 'access-control', severity: 'high', pass: ownerExpenseLedger.status === 200 && ownerExpenseLedger.text?.includes('Private hotel amount') && [403, 404].includes(pendingMemberExpenseLedger.status) && [403, 404].includes(pendingMemberExpenseBalances.status) && !pendingMemberExpenseLedger.text?.includes(fixtures.victimPrivateExpenseId) && !pendingMemberExpenseBalances.text?.includes(users.victim.id), detail: `owner-ledger ${ownerExpenseLedger.status}, pending-ledger/balances ${pendingMemberExpenseLedger.status}/${pendingMemberExpenseBalances.status}, private expense hidden ${!pendingMemberExpenseLedger.text?.includes(fixtures.victimPrivateExpenseId) && !pendingMemberExpenseBalances.text?.includes(users.victim.id)}` });
  r = await http('DELETE', `/trips/${fixtures.victimTripId}/expenses/${fixtures.attackerExpenseId}`, { token: tokens.victim });
  const crossTripExpenseStillExists = !!(await prisma.expense.findUnique({ where: { id: fixtures.attackerExpenseId }, select: { id: true } }));
  check({ id: 'B8', name: 'Changing a nested expense URL ID cannot target another trip', category: 'access-control', severity: 'high', pass: r.status === 404 && crossTripExpenseStillExists, detail: `status ${r.status}, foreign expense preserved ${crossTripExpenseStillExists}` });
  r = await http('GET', `/trips/${encodeURIComponent("' OR '1'='1")}/expenses`, { token: tokens.victim });
  check({ id: 'B9', name: 'SQL-shaped URL path identifier cannot select a trip', category: 'access-control', severity: 'high', pass: [400, 404].includes(r.status), detail: `status ${r.status}` });
  r = await http('GET', `/trips/${fixtures.victimTripId}/messages`, { token: atk });
  check({ id: 'B18', name: 'Pending trip member cannot read private trip chat', category: 'access-control', severity: 'high', pass: r.status === 403 && !r.text?.includes(fixtures.privateChatCanary), detail: `status ${r.status}, private message hidden ${!r.text?.includes(fixtures.privateChatCanary)}` });
  r = await http('GET', `/trips/${fixtures.attackerTripId}/messages`, { token: atk });
  check({ id: 'B19', name: 'Approved trip member can read their own trip chat', category: 'access-control', severity: 'medium', pass: r.status === 200 && r.text?.includes(fixtures.approvedChatCanary), detail: `status ${r.status}, own message present ${r.text?.includes(fixtures.approvedChatCanary)}` });
  r = await http('GET', `/reports/${fixtures.victimReportId}`, { token: atk });
  check({ id: 'B20', name: 'Changing a report URL ID cannot read another user report', category: 'access-control', severity: 'high', pass: r.status === 404 && !r.text?.includes(fixtures.victimReportCanary), detail: `status ${r.status}, private report content hidden ${!r.text?.includes(fixtures.victimReportCanary)}` });
  r = await http('POST', `/reports/${fixtures.victimReportId}/messages`, { token: atk, body: { body: 'Unauthorized synthetic reply' } });
  const foreignReportReplyCount = await prisma.reportMessage.count({ where: { reportId: fixtures.victimReportId, body: 'Unauthorized synthetic reply' } });
  check({ id: 'B21', name: 'Changing a report URL ID cannot add a reply to another user report', category: 'access-control', severity: 'high', pass: r.status === 404 && foreignReportReplyCount === 0, detail: `status ${r.status}, unauthorized reply rows ${foreignReportReplyCount}` });
  r = await http('DELETE', `/saved-places/${fixtures.victimSavedPlaceId}`, { token: atk });
  const victimSavedPlaceAfterForeignDelete = await prisma.userSavedPlace.findUnique({ where: { id: fixtures.victimSavedPlaceId }, select: { userId: true } });
  check({ id: 'B22', name: 'Changing a saved-place URL ID cannot delete another user place', category: 'access-control', severity: 'high', pass: r.status === 200 && victimSavedPlaceAfterForeignDelete?.userId === users.victim.id, detail: `status ${r.status}, victim place preserved ${victimSavedPlaceAfterForeignDelete?.userId === users.victim.id}` });
  const injectedPlaceId = `attacker-place-${tag}`;
  r = await http('POST', '/saved-places', { token: atk, body: { placeId: injectedPlaceId, name: 'Synthetic attacker saved place', userId: users.victim.id } });
  const savedPlaceOwner = await prisma.userSavedPlace.findUnique({ where: { userId_placeId: { userId: users.attacker.id, placeId: injectedPlaceId } }, select: { userId: true } });
  const victimInjectedPlace = await prisma.userSavedPlace.findUnique({ where: { userId_placeId: { userId: users.victim.id, placeId: injectedPlaceId } }, select: { id: true } });
  check({ id: 'B23', name: 'Saved-place body cannot assign the record to another user', category: 'access-control', severity: 'high', pass: r.status === 201 && savedPlaceOwner?.userId === users.attacker.id && !victimInjectedPlace, detail: `status ${r.status}, owner comes from authenticated session ${savedPlaceOwner?.userId === users.attacker.id}, victim record absent ${!victimInjectedPlace}` });
  r = await http('PUT', `/notifications/${fixtures.victimNotificationId}/read`, { token: atk, body: { userId: users.victim.id } });
  const victimNotificationAfterForeignRead = await prisma.notification.findUnique({ where: { id: fixtures.victimNotificationId }, select: { userId: true, isRead: true } });
  check({ id: 'B24', name: 'Changing a notification URL ID cannot change another user read state', category: 'access-control', severity: 'medium', pass: r.status === 200 && victimNotificationAfterForeignRead?.userId === users.victim.id && !victimNotificationAfterForeignRead.isRead, detail: `status ${r.status}, victim notification remains unread ${victimNotificationAfterForeignRead?.userId === users.victim.id && !victimNotificationAfterForeignRead.isRead}` });
  await prisma.pushToken.upsert({
    where: { token: fixtures.victimPushToken },
    create: { userId: users.victim.id, token: fixtures.victimPushToken, platform: 'android' },
    update: { userId: users.victim.id, platform: 'android' },
  });
  r = await http('POST', '/notifications/push/unregister', { token: atk, body: { token: fixtures.victimPushToken, userId: users.victim.id } });
  const victimPushTokenAfterForeignUnregister = await prisma.pushToken.findUnique({ where: { token: fixtures.victimPushToken }, select: { userId: true } });
  check({ id: 'B25', name: 'Another user cannot unregister a victim push token', category: 'access-control', severity: 'medium', pass: r.status === 200 && victimPushTokenAfterForeignUnregister?.userId === users.victim.id, detail: `status ${r.status}, victim token remains registered ${victimPushTokenAfterForeignUnregister?.userId === users.victim.id}` });
  const attackerPushToken = `ExpoPushToken[sectest_${tag}_attacker_device]`;
  r = await http('POST', '/notifications/push/register', { token: atk, body: { token: attackerPushToken, platform: 'android', userId: users.victim.id } });
  const attackerPushRegistration = await prisma.pushToken.findUnique({ where: { token: attackerPushToken }, select: { userId: true } });
  const victimPushRegistration = await prisma.pushToken.findFirst({ where: { token: attackerPushToken, userId: users.victim.id }, select: { id: true } });
  check({ id: 'B26', name: 'Push-token body cannot assign ownership to another user', category: 'access-control', severity: 'medium', pass: r.status === 200 && attackerPushRegistration?.userId === users.attacker.id && !victimPushRegistration, detail: `status ${r.status}, owner comes from authenticated session ${attackerPushRegistration?.userId === users.attacker.id}, victim registration absent ${!victimPushRegistration}` });
  r = await http('POST', `/offers/${fixtures.victimOfferId}/claim`, { token: atk, body: { userId: users.victim.id } });
  const victimOfferAfterForeignClaim = await prisma.offerRecipient.findUnique({ where: { offerId_userId: { offerId: fixtures.victimOfferId, userId: users.victim.id } }, select: { claimedAt: true } });
  const attackerOfferRecipient = await prisma.offerRecipient.findUnique({ where: { offerId_userId: { offerId: fixtures.victimOfferId, userId: users.attacker.id } }, select: { userId: true } });
  check({ id: 'B27', name: 'Another user cannot claim an offer assigned to the victim', category: 'access-control', severity: 'high', pass: r.status === 404 && victimOfferAfterForeignClaim?.claimedAt === null && !attackerOfferRecipient, detail: `status ${r.status}, victim offer remains unclaimed ${victimOfferAfterForeignClaim?.claimedAt === null}, attacker recipient absent ${!attackerOfferRecipient}` });
  const attackerOfferList = await http('GET', '/offers/mine', { token: atk });
  check({ id: 'B41', name: 'Wallet offer list does not disclose offers assigned to another user', category: 'privacy', severity: 'high', pass: attackerOfferList.status === 200 && Array.isArray(attackerOfferList.json?.data) && !attackerOfferList.text.includes(fixtures.victimOfferTitle) && !attackerOfferList.json.data.some((offer) => offer.id === fixtures.victimOfferId), detail: `status ${attackerOfferList.status}; victim offer absent ${!attackerOfferList.text.includes(fixtures.victimOfferTitle)}` });
  const attackerOfferPopup = await http('GET', '/offers/popup', { token: atk });
  check({ id: 'B42', name: 'Offer popup does not disclose another user’s assigned offer', category: 'privacy', severity: 'high', pass: attackerOfferPopup.status === 200 && Array.isArray(attackerOfferPopup.json?.data) && !attackerOfferPopup.text.includes(fixtures.victimOfferTitle) && !attackerOfferPopup.json.data.some((offer) => offer.id === fixtures.victimOfferId), detail: `status ${attackerOfferPopup.status}; victim offer absent ${!attackerOfferPopup.text.includes(fixtures.victimOfferTitle)}` });
  const attackerNotifications = await http('GET', '/notifications', { token: atk });
  check({ id: 'B43', name: 'Notification list does not disclose another user notifications', category: 'privacy', severity: 'high', pass: attackerNotifications.status === 200 && Array.isArray(attackerNotifications.json?.data) && !attackerNotifications.text.includes(fixtures.victimNotificationTitle) && !attackerNotifications.json.data.some((item) => item.id === fixtures.victimNotificationId), detail: `status ${attackerNotifications.status}; victim notification absent ${!attackerNotifications.text.includes(fixtures.victimNotificationTitle)}` });
  const markAllWithForeignOwner = await http('PUT', '/notifications/read-all', { token: atk, body: { userId: users.victim.id } });
  const [victimNotificationAfterReadAll, attackerNotificationAfterReadAll] = await Promise.all([
    prisma.notification.findUnique({ where: { id: fixtures.victimNotificationId }, select: { userId: true, isRead: true } }),
    prisma.notification.findUnique({ where: { id: fixtures.attackerNotificationId }, select: { userId: true, isRead: true } }),
  ]);
  check({ id: 'B44', name: 'Mark-all-read ignores a foreign userId and updates only caller notifications', category: 'access-control', severity: 'high', pass: markAllWithForeignOwner.status === 200 && victimNotificationAfterReadAll?.userId === users.victim.id && !victimNotificationAfterReadAll.isRead && attackerNotificationAfterReadAll?.userId === users.attacker.id && attackerNotificationAfterReadAll.isRead, detail: `status ${markAllWithForeignOwner.status}; victim remains unread and caller notification is read` });
  r = await http('GET', `/admin/verification-documents/${fixtures.victimPendingVerificationId}`, { token: atk });
  check({ id: 'B10', name: 'Normal user cannot fetch a private KYC document by URL ID', category: 'access-control', severity: 'high', pass: r.status === 403 && !r.text?.includes('sectest/private-document-placeholder'), detail: `status ${r.status}, synthetic storage reference hidden ${!r.text?.includes('sectest/private-document-placeholder')}` });
  r = await http('GET', `/admin/verification-documents/${fixtures.victimPendingVerificationId}`, { token: tokens.adminStaleMfa });
  check({ id: 'B11', name: 'Admin with stale MFA cannot fetch a private KYC document', category: 'auth', severity: 'high', pass: r.status === 403 && !r.text?.includes('sectest/private-document-placeholder'), detail: `status ${r.status}, synthetic storage reference hidden ${!r.text?.includes('sectest/private-document-placeholder')}` });
  r = await http('PUT', `/admin/verifications/${fixtures.victimPendingVerificationId}/approve`, { token: atk, body: {} });
  let verificationAfterUnauthorizedApprove = await prisma.verification.findUnique({ where: { id: fixtures.victimPendingVerificationId }, select: { status: true } });
  check({ id: 'B12', name: 'Normal user cannot approve another user KYC record', category: 'access-control', severity: 'high', pass: r.status === 403 && verificationAfterUnauthorizedApprove?.status === 'PENDING', detail: `status ${r.status}, verification remains ${verificationAfterUnauthorizedApprove?.status}` });
  r = await http('PUT', `/admin/verifications/${fixtures.victimPendingVerificationId}/approve`, { token: tokens.adminStaleMfa, body: {} });
  verificationAfterUnauthorizedApprove = await prisma.verification.findUnique({ where: { id: fixtures.victimPendingVerificationId }, select: { status: true } });
  check({ id: 'B13', name: 'Admin with stale MFA cannot approve a KYC record', category: 'auth', severity: 'high', pass: r.status === 403 && verificationAfterUnauthorizedApprove?.status === 'PENDING', detail: `status ${r.status}, verification remains ${verificationAfterUnauthorizedApprove?.status}` });
  r = await http('GET', '/admin/verifications', { token: tokens.adminStaleMfa });
  check({ id: 'B14', name: 'Admin with stale MFA cannot enumerate KYC records', category: 'auth', severity: 'high', pass: r.status === 403 && !r.text?.includes(fixtures.victimPendingVerificationId), detail: `status ${r.status}, synthetic record ID hidden ${!r.text?.includes(fixtures.victimPendingVerificationId)}` });
  r = await http('GET', `/verifications/status?userId=${encodeURIComponent(users.victim.id)}`, { token: atk });
  const ownVerificationIds = new Set((await prisma.verification.findMany({ where: { userId: users.attacker.id }, select: { id: true } })).map(({ id }) => id));
  const returnedVerificationIds = r.json?.data?.verifications?.map(({ id }) => id) || [];
  check({ id: 'B15', name: 'Verification status ignores a tampered userId query parameter', category: 'access-control', severity: 'high', pass: r.status === 200 && returnedVerificationIds.length > 0 && returnedVerificationIds.every((id) => ownVerificationIds.has(id)) && !returnedVerificationIds.includes(fixtures.victimPendingVerificationId), detail: `status ${r.status}, only caller-owned records ${returnedVerificationIds.every((id) => ownVerificationIds.has(id))}, victim record hidden ${!returnedVerificationIds.includes(fixtures.victimPendingVerificationId)}` });
  r = await http('POST', `/verifications/${fixtures.victimPendingVerificationId}/withdraw`, { token: atk, body: {} });
  const foreignVerificationAfterWithdraw = await prisma.verification.findUnique({ where: { id: fixtures.victimPendingVerificationId }, select: { status: true, userId: true } });
  check({ id: 'B16', name: 'User cannot withdraw another user KYC record by changing URL ID', category: 'access-control', severity: 'high', pass: r.status === 404 && foreignVerificationAfterWithdraw?.status === 'PENDING' && foreignVerificationAfterWithdraw?.userId === users.victim.id, detail: `status ${r.status}, foreign record remains pending ${foreignVerificationAfterWithdraw?.status === 'PENDING'}` });
  const reviewRaceResults = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const pending = await prisma.verification.create({ data: { userId: users.victim.id, documentType: 'PAN_FRONT', status: 'PENDING', digiLockerId: `cloudinary://sectest/race-${tag}-${attempt}` } });
    const raced = await Promise.all([
      http('PUT', `/admin/verifications/${pending.id}/approve`, { token: tokens.adminFreshMfa, body: {} }),
      http('POST', `/verifications/${pending.id}/withdraw`, { token: tokens.victim, body: {} }),
    ]);
    const settled = await prisma.verification.findUnique({ where: { id: pending.id }, select: { status: true, userId: true } });
    reviewRaceResults.push(raced.filter(({ status }) => status === 200).length === 1 && raced.filter(({ status }) => status === 409).length === 1 && ['VERIFIED', 'WITHDRAWN'].includes(settled?.status) && settled?.userId === users.victim.id);
  }
  check({ id: 'B17', name: 'Concurrent KYC approval and owner withdrawal settle exactly once', category: 'business-logic', severity: 'high', pass: reviewRaceResults.length === 5 && reviewRaceResults.every(Boolean), detail: `${reviewRaceResults.filter(Boolean).length}/5 races had one success, one conflict, and a single terminal state` });

  // C. Privilege escalation & mass assignment
  const profileUpdate = await http('PUT', `/users/${users.attacker.id}`, { token: atk, body: { name: 'Atk', role: 'ADMIN', isBanned: false } });
  r = await http('GET', '/auth/me', { token: atk });
  check({ id: 'C1', name: 'Cannot self-promote to ADMIN via profile update', category: 'privilege', severity: 'critical', pass: profileUpdate.status === 200 && r.status === 200 && r.json?.user?.id === users.attacker.id && r.json?.user?.role !== 'ADMIN', detail: `update ${profileUpdate.status}, read ${r.status}, role ${r.json?.user?.role}` });
  const freshVehicle = async () => (await prisma.vehicle.create({ data: { ownerId: users.attacker.id, make: 'Probe', model: 'MA', year: 2023, type: 'CAR', licensePlate: `MA${Date.now()}${Math.floor(Math.random() * 1000)}`, seats: 5, fuelType: 'Petrol', transmission: 'Manual', images: [], isVerified: false } })).id;
  let vId = await freshVehicle();
  r = await http('PUT', `/vehicles/${vId}`, { token: atk, body: { make: 'Probe', isVerified: true } });
  let after = await prisma.vehicle.findUnique({ where: { id: vId }, select: { isVerified: true } });
  check({ id: 'C2', name: 'Owner cannot self-mark vehicle as verified', category: 'mass-assignment', severity: 'high', pass: writePreservedField(r.status, after?.isVerified, false), detail: `update ${r.status}, verified ${after?.isVerified}` });
  vId = await freshVehicle();
  r = await http('PUT', `/vehicles/${vId}`, { token: atk, body: { make: 'Probe', ownerId: users.victim.id } });
  after = await prisma.vehicle.findUnique({ where: { id: vId }, select: { ownerId: true } });
  check({ id: 'C3', name: 'Client cannot reassign vehicle ownerId', category: 'mass-assignment', severity: 'high', pass: writePreservedField(r.status, after?.ownerId, users.attacker.id), detail: `update ${r.status}, owner unchanged ${after?.ownerId === users.attacker.id}` });
  check({ id: 'C4', name: 'Normal user blocked from admin API', category: 'privilege', severity: 'critical', pass: (await http('GET', '/admin/stats', { token: atk })).status === 403 });

  // G. Trip and announcement boundary validation (current-source regressions)
  const tripWriteBaseline = await prisma.trip.count({ where: { organizerId: users.attacker.id } });
  const validTrip = { title: 'Validation probe', destination: 'Synthetic city', startDate: new Date(Date.now() + 2 * day).toISOString(), endDate: new Date(Date.now() + 4 * day).toISOString(), maxParticipants: 6, budgetEstimate: 12000, isPublic: false };
  const invalidTripCreates = await Promise.all([
    http('POST', '/trips', { token: atk, body: { ...validTrip, isPublic: 'false' } }),
    http('POST', '/trips', { token: atk, body: { ...validTrip, budgetEstimate: 'Infinity' } }),
    http('POST', '/trips', { token: atk, body: { ...validTrip, maxParticipants: 51 } }),
    http('POST', '/trips', { token: atk, body: { ...validTrip, endDate: 'not-a-date' } }),
  ]);
  const tripWriteAfter = await prisma.trip.count({ where: { organizerId: users.attacker.id } });
  check({ id: 'G1', name: 'Malformed trip visibility, budget, capacity, and dates are rejected before insert', category: 'input-validation', severity: 'high', pass: invalidTripCreates.every((result) => result.status === 400) && tripWriteAfter === tripWriteBaseline, detail: `statuses ${invalidTripCreates.map(({ status }) => status).join(',')}, trip rows ${tripWriteBaseline}->${tripWriteAfter}` });
  const tripBeforeBadUpdate = await prisma.trip.findUnique({ where: { id: fixtures.attackerTripId }, select: { isPublic: true, budgetEstimate: true, maxParticipants: true } });
  const invalidTripUpdates = await Promise.all([
    http('PUT', `/trips/${fixtures.attackerTripId}`, { token: atk, body: { isPublic: 'false' } }),
    http('PUT', `/trips/${fixtures.attackerTripId}`, { token: atk, body: { budgetEstimate: 'Infinity' } }),
    http('PUT', `/trips/${fixtures.attackerTripId}`, { token: atk, body: { maxParticipants: 51 } }),
  ]);
  const tripAfterBadUpdate = await prisma.trip.findUnique({ where: { id: fixtures.attackerTripId }, select: { isPublic: true, budgetEstimate: true, maxParticipants: true } });
  check({ id: 'G2', name: 'Malformed trip update values are rejected without changing visibility or budget', category: 'input-validation', severity: 'high', pass: invalidTripUpdates.every((result) => result.status === 400) && JSON.stringify(tripAfterBadUpdate) === JSON.stringify(tripBeforeBadUpdate), detail: `statuses ${invalidTripUpdates.map(({ status }) => status).join(',')}, stored fields unchanged ${JSON.stringify(tripAfterBadUpdate) === JSON.stringify(tripBeforeBadUpdate)}` });
  const announcementBaseline = await prisma.announcement.count({ where: { tripId: fixtures.attackerTripId } });
  const invalidAnnouncements = await Promise.all([
    http('POST', `/trips/${fixtures.attackerTripId}/announcements`, { token: atk, body: { title: 'x'.repeat(121), content: 'Within the trip limit.' } }),
    http('POST', `/trips/${fixtures.attackerTripId}/announcements`, { token: atk, body: { title: 'Update', content: 'x'.repeat(5001) } }),
    http('POST', `/trips/${fixtures.attackerTripId}/announcements`, { token: atk, body: { title: 'Update', content: 'Within the trip limit.', isPinned: 'false' } }),
  ]);
  const announcementAfter = await prisma.announcement.count({ where: { tripId: fixtures.attackerTripId } });
  check({ id: 'G3', name: 'Oversized or mistyped announcements are rejected before insert', category: 'input-validation', severity: 'medium', pass: invalidAnnouncements.every((result) => result.status === 400) && announcementAfter === announcementBaseline, detail: `statuses ${invalidAnnouncements.map(({ status }) => status).join(',')}, announcement rows ${announcementBaseline}->${announcementAfter}` });

  // D. Injection & XSS
  const sqli = "' OR '1'='1' --";
  r = await http('GET', `/trips?search=${encodeURIComponent(sqli)}`);
  const noSearchMatches = r.json?.pagination?.total === 0 && Array.isArray(r.json?.data) && r.json.data.length === 0;
  check({ id: 'D1', name: 'Boolean-style SQL input stays literal and cannot broaden trip search', category: 'injection', severity: 'critical', pass: r.status === 200 && noSearchMatches, detail: `status ${r.status}, no matches ${noSearchMatches}` });
  r = await http('GET', `/rentals/listings?location=${encodeURIComponent(sqli)}`);
  const noRentalSearchMatches = r.status === 200 && Array.isArray(r.json?.data) && r.json.data.length === 0;
  check({ id: 'D14', name: 'Boolean-style SQL input stays literal in rental location search', category: 'injection', severity: 'high', pass: noRentalSearchMatches, detail: `status ${r.status}, no matches ${noRentalSearchMatches}` });
  r = await http('GET', `/rentals/listings/${encodeURIComponent(sqli)}`);
  check({ id: 'D15', name: 'SQL-shaped rental listing URL cannot select a listing', category: 'access-control', severity: 'high', pass: r.status === 404, detail: `status ${r.status}` });
  r = await http('POST', '/auth/request-otp', { body: { contact: { not: '' } } });
  check({ id: 'D2', name: 'Object/operator injection in contact handled cleanly', category: 'input-validation', severity: 'low', pass: r.status >= 400 && r.status < 500, detail: `status ${r.status} (500 = unhandled type)` });
  const xss = '<script>alert(document.cookie)</script>';
  const created = await http('POST', '/trips', { token: atk, body: { title: xss, destination: 'XSS City', startDate: new Date(Date.now() + day).toISOString().slice(0, 10), endDate: new Date(Date.now() + 2 * day).toISOString().slice(0, 10), maxParticipants: 4, isPublic: true } });
  let xssEscaped = false; let shareDetail = `trip creation status ${created.status}`;
  if (created.json?.data?.id) {
    const share = await fetch(`${BASE}/share/trips/${created.json.data.id}`, { headers: { 'User-Agent': 'WhatsApp/2.23' }, redirect: 'manual' });
    xssEscaped = sharePreviewEscapesPayload(share.status, await share.text(), xss);
    shareDetail = `preview ${share.status}, raw script present: ${!xssEscaped}`;
    await prisma.trip.delete({ where: { id: created.json.data.id } }).catch(() => {});
  }
  check({ id: 'D3', name: 'Stored title is HTML-escaped in share preview', category: 'xss', severity: 'high', pass: xssEscaped, detail: shareDetail });

  // D4-D6. Trip Pakki Hai is guest-accessible, so verify its boundary with
  // synthetic poll data and confirm the browser key is never stored or echoed.
  const pollDate = new Date(Date.now() + 3 * day).toISOString().slice(0, 10);
  const pollPayload = {
    title: `Security test ${tag}`,
    dates: [pollDate],
    fixed: 18000,
    individual: 1200,
    ceiling: 9000,
    target: 6,
    deadline: new Date(Date.now() + day).toISOString(),
  };
  const sqlShapedTitle = "' OR '1'='1";
  const beforeLiteralPoll = await prisma.tripPoll.count();
  const literalPoll = await http('POST', '/trips/polls', { clientIp: testClientIp, body: { ...pollPayload, title: sqlShapedTitle } });
  const literalPollId = literalPoll.json?.id;
  if (literalPollId) createdPollIds.push(literalPollId);
  const afterLiteralPoll = await prisma.tripPoll.count();
  const storedLiteral = literalPollId
    ? await prisma.tripPoll.findUnique({ where: { id: literalPollId }, select: { title: true } })
    : null;
  check({ id: 'D4', name: 'Trip Pakki Hai stores SQL-shaped title as literal data', category: 'injection', severity: 'high', pass: literalPoll.status === 201 && afterLiteralPoll === beforeLiteralPoll + 1 && storedLiteral?.title === sqlShapedTitle, detail: `status ${literalPoll.status}, rows ${beforeLiteralPoll} -> ${afterLiteralPoll}, literal preserved ${storedLiteral?.title === sqlShapedTitle}` });

  const createdPoll = await http('POST', '/trips/polls', { clientIp: testClientIp, body: pollPayload });
  const pollId = createdPoll.json?.id;
  if (pollId) createdPollIds.push(pollId);
  const validPollId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(pollId || '');
  const badPollId = await http('POST', `/trips/polls/${encodeURIComponent("' OR '1'='1")}`, { body: { secret: 'a'.repeat(64) } });
  check({ id: 'D5', name: 'Trip Pakki Hai rejects tampered invitation IDs', category: 'access-control', severity: 'high', pass: createdPoll.status === 201 && validPollId && badPollId.status === 400, detail: `create ${createdPoll.status}, tampered id ${badPollId.status}` });

  if (validPollId) {
    const secret = 'a'.repeat(64);
    const vote = { name: `Guest ${tag}`, choice: 'Yes', dates: [pollDate], budget: 4101 };
    const savedVote = await http('POST', `/trips/polls/${pollId}`, { clientIp: testClientIp, body: { secret, vote } });
    const otherSecret = 'b'.repeat(64);
    const otherView = await http('POST', `/trips/polls/${pollId}`, { clientIp: testClientIp, body: { secret: otherSecret } });
    const dbVotes = await prisma.tripPollVote.findMany({ where: { pollId }, select: { key: true, budget: true, reminderUser: true } });
    const voteIsHashed = dbVotes.length === 1 && dbVotes[0].key !== secret && /^[a-f0-9]{64}$/.test(dbVotes[0].key);
    const privateBudgetHidden = !otherView.text.includes('4101') && otherView.json?.mine === null && otherView.json?.fits === null;
    const noStore = savedVote.headers?.get('cache-control')?.includes('no-store') && otherView.headers?.get('cache-control')?.includes('no-store');
    check({ id: 'D6', name: 'Guest poll keys are hashed and budgets stay private from other invite keys', category: 'privacy', severity: 'high', pass: savedVote.status === 200 && savedVote.json?.mine?.budget === 4101 && privateBudgetHidden && voteIsHashed && dbVotes[0]?.reminderUser === null && noStore, detail: `vote ${savedVote.status}, other view ${otherView.status}, rows ${dbVotes.length}, private budget ${privateBudgetHidden}, hashed key ${voteIsHashed}` });
  } else {
    check({ id: 'D6', name: 'Guest poll keys are hashed and budgets stay private from other invite keys', category: 'privacy', severity: 'high', pass: false, detail: `poll creation status ${createdPoll.status}` });
  }

  const racePoll = await http('POST', '/trips/polls', { body: {
    ...pollPayload,
    title: `Deadline lock race ${tag}`,
  } });
  const racePollId = racePoll.json?.id;
  if (racePollId) createdPollIds.push(racePollId);
  let releasePollLock;
  let pollLockAcquired;
  const lockAcquired = new Promise((resolve) => { pollLockAcquired = resolve; });
  const releaseLock = new Promise((resolve) => { releasePollLock = resolve; });
  let deadlineRaceResponse;
  let waitObserved = false;
  if (racePoll.status === 201 && racePollId) {
    const lockHolder = prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "TripPoll" WHERE "id" = ${racePollId} FOR UPDATE`;
      pollLockAcquired();
      await releaseLock;
      await tx.tripPoll.update({ where: { id: racePollId }, data: { deadline: new Date(Date.now() - 1000) } });
    }, { timeout: 10000 });
    await lockAcquired;
    const lateVote = http('POST', `/trips/polls/${racePollId}`, { body: {
      secret: randomBytes(32).toString('hex'),
      vote: { name: `Late guest ${tag}`, choice: 'Yes', dates: [pollDate], budget: 5000 },
    } });
    try {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const [activity] = await prisma.$queryRaw`SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE wait_event_type = 'Lock' AND state = 'active'
            AND query ILIKE '%TripPoll%FOR UPDATE%'
        ) AS waiting`;
        if (activity?.waiting) { waitObserved = true; break; }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    } finally {
      releasePollLock();
    }
    deadlineRaceResponse = await lateVote;
    await lockHolder;
  }
  const raceVotes = racePollId
    ? await prisma.tripPollVote.count({ where: { pollId: racePollId } })
    : null;
  check({ id: 'D17', name: 'Trip Pakki Hai rejects a vote after deadline while waiting for the row lock', category: 'access-control', severity: 'high', pass: racePoll.status === 201 && waitObserved && deadlineRaceResponse?.status === 409 && raceVotes === 0, detail: `poll ${racePoll.status}, PostgreSQL lock wait observed ${waitObserved}, vote status ${deadlineRaceResponse?.status ?? 'not sent'}, stored votes ${raceVotes ?? 'unavailable'}` });

  const forgedPollId = 'attacker-chosen-poll-id';
  const massAssignedPoll = await http('POST', '/trips/polls', { clientIp: testClientIp, body: {
    ...pollPayload,
    id: forgedPollId,
    title: `Mass assignment ${tag}`,
    votes: [{ key: 'attacker-supplied-key', name: 'Forged vote', choice: 'Yes', dates: [pollDate], budget: 999999 }],
  } });
  const massAssignedPollId = massAssignedPoll.json?.id;
  if (massAssignedPollId) createdPollIds.push(massAssignedPollId);
  const massAssignedState = massAssignedPollId
    ? await prisma.tripPoll.findUnique({ where: { id: massAssignedPollId }, include: { votes: true } })
    : null;
  check({ id: 'P1', name: 'Trip poll ignores client ID and vote mass assignment', category: 'mass-assignment', severity: 'high', pass: massAssignedPoll.status === 201 && massAssignedPollId && massAssignedPollId !== forgedPollId && massAssignedState?.votes.length === 0, detail: `create ${massAssignedPoll.status}, generated id ${!!massAssignedPollId}, injected votes ${massAssignedState?.votes.length ?? 'unavailable'}` });

  let pollThrottled = false;
  let pollRequestStatus = 0;
  if (validPollId) {
    for (let i = 0; i < 65; i += 1) {
      pollRequestStatus = (await http('POST', `/trips/polls/${pollId}`, { clientIp: testClientIp, body: { secret: randomBytes(32).toString('hex') } })).status;
      if (pollRequestStatus === 429) { pollThrottled = true; break; }
    }
  }
  check({ id: 'P2', name: 'Trip poll endpoint is rate limited', category: 'hardening', severity: 'medium', pass: pollThrottled, detail: `last status ${pollRequestStatus}` });

  // E. Payment integrity
  const attackerWallet = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerSpendCount = await prisma.walletTransaction.count({ where: { walletId: attackerWallet.id, type: 'SPEND' } });
  const attackerPaymentCount = await prisma.payment.count({ where: { userId: users.attacker.id } });
  const attackerBookingBefore = await prisma.rentalBooking.findUnique({ where: { id: fixtures.attackerBookingId }, select: { status: true, totalPrice: true } });
  const attackerBalanceBefore = attackerWallet.balance;
  r = await http('POST', `/rentals/bookings/${fixtures.attackerBookingId}/pay`, { token: atk, body: { method: 'wallet', expectedAmount: 1 } });
  const attackerBookingAfter = await prisma.rentalBooking.findUnique({ where: { id: fixtures.attackerBookingId }, select: { status: true } });
  const attackerWalletAfter = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerSpendCountAfter = await prisma.walletTransaction.count({ where: { walletId: attackerWallet.id, type: 'SPEND' } });
  const attackerPaymentCountAfter = await prisma.payment.count({ where: { userId: users.attacker.id } });
  const underpaymentRejectedWithoutMutation = r.status === 409
    && attackerBookingBefore.status === 'CONFIRMED'
    && attackerBookingAfter?.status === 'CONFIRMED'
    && attackerWalletAfter?.balance === attackerBalanceBefore
    && attackerSpendCountAfter === attackerSpendCount
    && attackerPaymentCountAfter === attackerPaymentCount;
  check({ id: 'E1', name: 'Wrong (tiny) expected booking amount is rejected without charge or state change', category: 'payment', severity: 'critical', pass: underpaymentRejectedWithoutMutation, detail: `status ${r.status}, booking ${attackerBookingBefore.status}->${attackerBookingAfter?.status}, wallet unchanged ${attackerWalletAfter?.balance === attackerBalanceBefore}, spends ${attackerSpendCount}->${attackerSpendCountAfter}, payments ${attackerPaymentCount}->${attackerPaymentCountAfter}` });
  const victimTopupBeforeVerify = await prisma.walletTransaction.findFirst({ where: { referenceId: fixtures.victimTopupOrderId, type: 'TOPUP' }, select: { status: true } });
  const victimBalanceBeforeVerify = (await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { balance: true } }))?.balance;
  r = await http('POST', '/wallet/topup/verify', { token: atk, body: { orderId: fixtures.victimTopupOrderId } });
  const victimTopupAfterVerify = await prisma.walletTransaction.findFirst({ where: { referenceId: fixtures.victimTopupOrderId, type: 'TOPUP' }, select: { status: true } });
  const victimBalanceAfterVerify = (await prisma.wallet.findUnique({ where: { userId: users.victim.id }, select: { balance: true } }))?.balance;
  check({ id: 'E2', name: "Cannot verify another user's top-up or alter its wallet", category: 'payment', severity: 'high', pass: r.status === 403 && victimTopupBeforeVerify?.status === 'PENDING' && victimTopupAfterVerify?.status === 'PENDING' && victimBalanceAfterVerify === victimBalanceBeforeVerify, detail: `status ${r.status}, order ${victimTopupBeforeVerify?.status}->${victimTopupAfterVerify?.status}, wallet unchanged ${victimBalanceAfterVerify === victimBalanceBeforeVerify}` });
  // Keep these checks in their own limiter bucket; the full suite intentionally
  // sends enough requests to exercise rate limits before reaching payments.
  const beforeResponse = await http('GET', '/wallet', { token: vic, clientIp: walletPaymentTestIp });
  const before = beforeResponse.json?.data?.balance;
  const victimTopupBeforeWebhook = await prisma.walletTransaction.findFirst({ where: { referenceId: fixtures.victimTopupOrderId, type: 'TOPUP' }, select: { status: true } });
  const forgedWebhook = await fetch(`${API}/wallet/webhook/cashfree`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': randomTestIpv6() }, body: JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: fixtures.victimTopupOrderId, order_status: 'PAID' } } }) }).catch(() => ({ status: 0 }));
  const afterResponse = await http('GET', '/wallet', { token: vic, clientIp: walletPaymentTestIp });
  const afterBal = afterResponse.json?.data?.balance;
  const victimTopupAfterWebhook = await prisma.walletTransaction.findFirst({ where: { referenceId: fixtures.victimTopupOrderId, type: 'TOPUP' }, select: { status: true } });
  check({ id: 'E3', name: 'Unsigned forged payment webhook cannot credit or settle a top-up', category: 'payment', severity: 'critical', pass: forgedWebhook.status === 401 && walletBalanceUnchanged({ status: beforeResponse.status, balance: before }, { status: afterResponse.status, balance: afterBal }) && victimTopupBeforeWebhook?.status === 'PENDING' && victimTopupAfterWebhook?.status === 'PENDING', detail: `status ${forgedWebhook.status}, wallet reads ${beforeResponse.status}/${afterResponse.status}, balance ${before}->${afterBal}, order ${victimTopupBeforeWebhook?.status}->${victimTopupAfterWebhook?.status}` });
  const attackerWalletBeforeTopup = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerTransactionsBeforeTopup = await prisma.walletTransaction.count({ where: { walletId: attackerWalletBeforeTopup.id } });
  const negativeTopup = await http('POST', '/wallet/topup', { token: atk, clientIp: walletPaymentTestIp, body: { amount: -5000 } });
  const attackerWalletAfterTopup = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerTransactionsAfterTopup = await prisma.walletTransaction.count({ where: { walletId: attackerWalletBeforeTopup.id } });
  check({ id: 'E4', name: 'Negative top-up rejected without wallet or ledger mutation', category: 'payment', severity: 'high', pass: negativeTopup.status === 400 && attackerWalletAfterTopup?.balance === attackerWalletBeforeTopup.balance && attackerTransactionsAfterTopup === attackerTransactionsBeforeTopup, detail: `status ${negativeTopup.status}, wallet unchanged ${attackerWalletAfterTopup?.balance === attackerWalletBeforeTopup.balance}, transactions ${attackerTransactionsBeforeTopup}->${attackerTransactionsAfterTopup}` });
  const attackerWalletBeforeWithdraw = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerTransactionsBeforeWithdraw = await prisma.walletTransaction.count({ where: { walletId: attackerWalletBeforeWithdraw.id } });
  r = await http('POST', '/wallet/withdraw', { token: atk, clientIp: walletPaymentTestIp, body: { amount: 1000000, mode: 'upi', upiId: 'x@upi', accountName: 'X' } });
  const attackerWalletAfterWithdraw = await prisma.wallet.findUnique({ where: { userId: users.attacker.id } });
  const attackerTransactionsAfterWithdraw = await prisma.walletTransaction.count({ where: { walletId: attackerWalletBeforeWithdraw.id } });
  check({ id: 'E5', name: 'Cannot withdraw more than wallet balance or create a payout', category: 'payment', severity: 'critical', pass: r.status === 400 && attackerWalletAfterWithdraw?.balance === attackerWalletBeforeWithdraw.balance && attackerWalletAfterWithdraw?.promoBalance === attackerWalletBeforeWithdraw.promoBalance && attackerTransactionsAfterWithdraw === attackerTransactionsBeforeWithdraw, detail: `status ${r.status}, balances unchanged ${attackerWalletAfterWithdraw?.balance === attackerWalletBeforeWithdraw.balance && attackerWalletAfterWithdraw?.promoBalance === attackerWalletBeforeWithdraw.promoBalance}, transactions ${attackerTransactionsBeforeWithdraw}->${attackerTransactionsAfterWithdraw}` });

  const victimBanStateBefore = await prisma.user.findUnique({ where: { id: users.victim.id }, select: { isBanned: true, banReason: true, refreshToken: true, hostRefreshToken: true } });
  const userBanAttempt = await http('PUT', `/admin/users/${users.victim.id}/ban`, { token: atk, body: { isBanned: true, banReason: 'unauthorized synthetic probe' } });
  const staleMfaBanAttempt = await http('PUT', `/admin/users/${users.victim.id}/ban`, { token: tokens.adminStaleMfa, body: { isBanned: true, banReason: 'stale MFA synthetic probe' } });
  const sqlShapedBanTarget = await http('PUT', '/admin/users/%27%20OR%201%3D1--/ban', { token: tokens.adminFreshMfa, body: { isBanned: true } });
  const malformedBanState = await http('PUT', `/admin/users/${users.victim.id}/ban`, { token: tokens.adminFreshMfa, body: { isBanned: { $ne: false } } });
  const selfBanAttempt = await http('PUT', `/admin/users/${users.admin.id}/ban`, { token: tokens.adminFreshMfa, body: { isBanned: true } });
  const peerAdminBanAttempt = await http('PUT', `/admin/users/${users.admin.id}/ban`, { token: sign(fixtures.mfaRaceAdmins[0].id, { claims: { mfaAt: Date.now() } }), body: { isBanned: true } });
  const victimBanStateAfterDenied = await prisma.user.findUnique({ where: { id: users.victim.id }, select: { isBanned: true, banReason: true, refreshToken: true, hostRefreshToken: true } });
  const syntheticBan = await http('PUT', `/admin/users/${users.victim.id}/ban`, { token: tokens.adminFreshMfa, body: { isBanned: true, banReason: 'synthetic security test' } });
  const victimStateAfterBan = await prisma.user.findUnique({ where: { id: users.victim.id }, select: { isBanned: true, banReason: true, refreshToken: true, hostRefreshToken: true } });
  const syntheticUnban = await http('PUT', `/admin/users/${users.victim.id}/ban`, { token: tokens.adminFreshMfa, body: { isBanned: false } });
  await prisma.user.update({ where: { id: users.victim.id }, data: { refreshToken: victimBanStateBefore?.refreshToken ?? null, hostRefreshToken: victimBanStateBefore?.hostRefreshToken ?? null } });
  const victimStateAfterUnban = await prisma.user.findUnique({ where: { id: users.victim.id }, select: { isBanned: true, banReason: true, refreshToken: true, hostRefreshToken: true } });
  check({ id: 'B67', name: 'User bans enforce admin, fresh MFA, target, input and self/admin guards and restore synthetic state', category: 'privilege', severity: 'critical', pass: userBanAttempt.status === 403 && staleMfaBanAttempt.status === 403 && sqlShapedBanTarget.status === 404 && malformedBanState.status === 400 && selfBanAttempt.status === 400 && peerAdminBanAttempt.status === 400 && victimBanStateBefore?.isBanned === false && victimBanStateAfterDenied?.isBanned === false && victimBanStateAfterDenied?.banReason === victimBanStateBefore?.banReason && victimBanStateAfterDenied?.refreshToken === victimBanStateBefore?.refreshToken && victimBanStateAfterDenied?.hostRefreshToken === victimBanStateBefore?.hostRefreshToken && syntheticBan.status === 200 && victimStateAfterBan?.isBanned === true && victimStateAfterBan?.banReason === 'synthetic security test' && victimStateAfterBan?.refreshToken === null && victimStateAfterBan?.hostRefreshToken === null && syntheticUnban.status === 200 && victimStateAfterUnban?.isBanned === false && victimStateAfterUnban?.banReason === null && victimStateAfterUnban?.refreshToken === (victimBanStateBefore?.refreshToken ?? null) && victimStateAfterUnban?.hostRefreshToken === (victimBanStateBefore?.hostRefreshToken ?? null), detail: `user/stale-MFA/SQL-ID/invalid/self/peer-admin/fresh-ban/unban statuses ${userBanAttempt.status}/${staleMfaBanAttempt.status}/${sqlShapedBanTarget.status}/${malformedBanState.status}/${selfBanAttempt.status}/${peerAdminBanAttempt.status}/${syntheticBan.status}/${syntheticUnban.status}; denied state unchanged ${victimBanStateAfterDenied?.isBanned === victimBanStateBefore?.isBanned}; synthetic ban token revocation ${victimStateAfterBan?.refreshToken === null && victimStateAfterBan?.hostRefreshToken === null}; fixture restored ${victimStateAfterUnban?.refreshToken === (victimBanStateBefore?.refreshToken ?? null) && victimStateAfterUnban?.hostRefreshToken === (victimBanStateBefore?.hostRefreshToken ?? null)}` });

  // F. Transport, headers, rate limiting
  r = await http('GET', '/trips?limit=1');
  check({ id: 'F1', name: 'Security headers present (helmet)', category: 'hardening', severity: 'medium', pass: !!(r.headers.get('x-content-type-options') || r.headers.get('x-frame-options') || r.headers.get('content-security-policy')) });
  r = await http('GET', '/trips?limit=1', { origin: 'https://evil.example.com' });
  check({ id: 'F2', name: 'CORS does not reflect an unknown origin', category: 'hardening', severity: 'medium', pass: r.headers.get('access-control-allow-origin') !== 'https://evil.example.com' });
  const allowedBrowserPreflight = await http('OPTIONS', '/auth/refresh', { origin: 'https://pickandsync.com', headers: { 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
  const allowedCookieRefresh = await http('POST', '/auth/refresh', { origin: 'https://pickandsync.com', headers: { Cookie: 'refresh_token=synthetic-invalid-refresh-token' } });
  const deniedCookieRefresh = await http('POST', '/auth/refresh', { origin: 'https://evil.example.com', headers: { Cookie: 'refresh_token=synthetic-invalid-refresh-token' } });
  const opaqueCookieRefresh = await http('POST', '/auth/refresh', { origin: 'null', headers: { Cookie: 'refresh_token=synthetic-invalid-refresh-token' } });
  check({ id: 'F6', name: 'Credentialed browser CORS allows the site origin and blocks cross-site/opaque cookie writes', category: 'hardening', severity: 'high', pass: allowedBrowserPreflight.status === 204 && allowedBrowserPreflight.headers.get('access-control-allow-origin') === 'https://pickandsync.com' && allowedBrowserPreflight.headers.get('access-control-allow-credentials') === 'true' && allowedCookieRefresh.status === 401 && allowedCookieRefresh.headers.get('access-control-allow-origin') === 'https://pickandsync.com' && allowedCookieRefresh.headers.get('access-control-allow-credentials') === 'true' && deniedCookieRefresh.status === 403 && deniedCookieRefresh.headers.get('access-control-allow-origin') !== 'https://evil.example.com' && opaqueCookieRefresh.status === 403 && opaqueCookieRefresh.headers.get('access-control-allow-origin') === 'null' && opaqueCookieRefresh.headers.get('access-control-allow-credentials') !== 'true', detail: `preflight/allowed/evil/opaque statuses ${allowedBrowserPreflight.status}/${allowedCookieRefresh.status}/${deniedCookieRefresh.status}/${opaqueCookieRefresh.status}; credentialed site origin confirmed, hostile origins blocked` });
  check({ id: 'F3', name: 'Private RC uploads are not served', category: 'hardening', severity: 'high', pass: (await fetch(`${BASE}/uploads/rc/anything.jpg`)).status === 404 });
  const huge = await http('POST', '/auth/request-otp', { clientIp: testClientIp, body: { contact: 'x@test.local', blob: 'a'.repeat(11 * 1024 * 1024) } });
  check({ id: 'F4', name: 'Oversized request body rejected', category: 'hardening', severity: 'low', pass: [400, 413].includes(huge.status), detail: `status ${huge.status}` });
  let got429 = false;
  for (let i = 0; i < 40; i += 1) { if ((await http('POST', '/auth/request-otp', { clientIp: testClientIp, body: { contact: `flood${i}.${tag}@test.local` } })).status === 429) { got429 = true; break; } }
  check({ id: 'F5', name: 'Auth endpoint is rate limited', category: 'hardening', severity: 'medium', pass: got429 });
}

(async () => {
  let failedHard = 0;
  let cleanupFailed = false;
  try {
    const ctx = await seed();
    const authProbe = await http('GET', '/auth/me', { token: ctx.tokens.attacker });
    if (!hasValidSeededAuth(authProbe, ctx.users.attacker.id)) {
      throw new Error(`Seeded valid-token preflight failed (HTTP ${authProbe.status}); refusing to run security assertions against an unhealthy test API/database.`);
    }
    await run(ctx);
  } catch (e) {
    console.error('\nSuite error:', e);
    failedHard = 1;
  } finally {
    await cleanup().catch((e) => { cleanupFailed = true; console.error('cleanup failed:', e.message); });
    const fails = results.filter((t) => !t.pass);
    const bySev = (s) => fails.filter((t) => t.severity === s).length;
    console.log(`\n${results.length} tests, ${results.length - fails.length} passed, ${fails.length} failed`);
    console.log(`Failing by severity: critical ${bySev('critical')}, high ${bySev('high')}, medium ${bySev('medium')}, low ${bySev('low')}`);
    await prisma.$disconnect();
    process.exit(failedHard || cleanupFailed || fails.length ? 1 : 0);
  }
})();
