import { createHmac } from 'node:crypto';
import { AppError } from './AppError.js';

export const CAMPAIGN_ID = 'new-year-2027-signup';
export const CREDIT_INR = 100;
export const MAX_CLAIMS = 50;
export const MAX_TOTAL_INR = CREDIT_INR * MAX_CLAIMS;
const EARLIEST_START = Date.parse('2026-12-31T18:30:00.000Z');
export const END_EXCLUSIVE = new Date('2027-01-07T18:30:00.000Z'); // Jan 8 00:00 IST
const DOMAIN_DENY = new Set(['example.com', 'test.com', 'localhost', 'packandsync.local',
    'mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'yopmail.com']);

// Fail closed, without affecting ordinary email sign-in when disabled or misconfigured.
// No user-supplied dates, amount, cap or email identity can influence an award.
export function campaignConfig(env = process.env) {
    const start = env.NEW_YEAR_SIGNUP_PROMO_START_AT;
    const secret = env.NEW_YEAR_SIGNUP_PROMO_IDENTITY_SECRET;
    if (env.NEW_YEAR_SIGNUP_PROMO_ENABLED !== 'true' ||
        typeof start !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(start) ||
        typeof secret !== 'string' || !/^[a-f0-9]{64}$/i.test(secret)) return null;
    const startAt = new Date(start);
    if (!Number.isFinite(startAt.getTime()) || startAt.getTime() < EARLIEST_START ||
        startAt >= END_EXCLUSIVE) return null;
    return { startAt, secret };
}

export function campaignOpen(config, now) {
    return Boolean(config && now >= config.startAt && now < END_EXCLUSIVE);
}

/** Promo-only canonicalization, never modifies the actual sign-in email. */
export function canonicalPromoEmail(email) {
    if (typeof email !== 'string') return null;
    const match = /^([^\s@]+)@([^\s@]+\.[^\s@]+)$/.exec(email.trim().toLowerCase());
    if (!match) return null;
    let [, local, domain] = match;
    if (DOMAIN_DENY.has(domain)) return null;
    if (domain === 'gmail.com' || domain === 'googlemail.com') {
        domain = 'gmail.com';
        local = local.split('+')[0].replaceAll('.', '');
    } else {
        // Reject obvious plus-address variants for this promotion (ordinary login remains valid).
        if (local.includes('+')) return null;
    }
    if (!local) return null;
    return local + '@' + domain;
}

function eligibleRegistrationAt({ isRegister, channel, email, now, config = campaignConfig() }) {
    return isRegister === true && channel === 'email' && campaignOpen(config, now) &&
        canonicalPromoEmail(email) ? now : null;
}

const keyFingerprint = config => createHmac('sha256', config.secret).update(CAMPAIGN_ID + ':key').digest('hex');
const effectiveOpen = (row, config, now) => Boolean(row?.active && row.activatedAt &&
    row.identityKeyFingerprint === (config && keyFingerprint(config)) &&
    now >= row.activatedAt && campaignOpen(config, now));

export async function registrationPromoTimestamp(prisma, { isRegister, channel, email, now, config = campaignConfig() }) {
    if (!eligibleRegistrationAt({ isRegister, channel, email, now, config })) return null;
    const row = await lockCampaign(prisma);
    return effectiveOpen(row, config, now) ? now : null;
}

async function lockCampaign(tx) {
    const rows = await tx.$queryRaw`SELECT "id", "identityKeyFingerprint", "active", "version", "activatedAt", "lastChangeAt"
        FROM "signup_promo_campaigns" WHERE "id" = ${CAMPAIGN_ID} FOR UPDATE`;
    if (rows.length !== 1) throw new AppError('Signup promotion is not initialized.', 503);
    return rows[0];
}

/** Admin-only caller. Every actual state change and its audit record share a transaction. */
export async function setNewYearSignupPromo(tx, { action, expectedVersion, acknowledgement, adminId,
    config = campaignConfig(), now = new Date() }) {
    if (!adminId || !['start','pause'].includes(action) || !Number.isInteger(expectedVersion) || expectedVersion < 0 ||
        (action === 'start' && acknowledgement !== 'ENABLE INR 5000')) {
        throw new AppError('Invalid promotion control request.', 400);
    }
    const row = await lockCampaign(tx);
    const active = action === 'start';
    if (row.active === active) return false; // retry of the same desired state is harmless
    if (row.version !== expectedVersion) throw new AppError('Promotion state changed. Refresh before trying again.', 409);
    if (active) {
        if (!campaignOpen(config, now)) throw new AppError('Promotion is not configured or its window has closed.', 409);
        if (row.identityKeyFingerprint && row.identityKeyFingerprint !== keyFingerprint(config)) {
            throw new AppError('Promotion identity key changed. Reconcile before enabling.', 409);
        }
        const count = await tx.signupPromoClaim.count({where:{campaignId:CAMPAIGN_ID}});
        if (count >= MAX_CLAIMS) throw new AppError('All 50 promo credits have already been allocated.', 409);
    }
    const changed = await tx.signupPromoCampaign.update({
        where: {id:CAMPAIGN_ID}, data: {active, version:{increment:1}, lastChangeAt:now,
            ...(active ? {activatedAt:row.activatedAt || now, identityKeyFingerprint:keyFingerprint(config)} : {})},
    });
    await tx.adminAuditLog.create({data:{adminId, action:active?'SIGNUP_PROMO_START':'SIGNUP_PROMO_PAUSE',
        targetType:'SIGNUP_PROMO',targetId:CAMPAIGN_ID,summary:active?'Enabled capped ₹5,000 New Year rental credit campaign':'Paused New Year rental credit campaign',
        metadata:{active,version:changed.version,maxTotalInr:MAX_TOTAL_INR,maxClaims:MAX_CLAIMS}}});
    return true;
}

/**
 * Invoked only inside the OTP-consumption transaction. Campaign row serializes allocation
 * across instances. Grant, claim and verification commit or roll back together.
 * A DB check on slot (1..50) and uniqueness provide an independent hard cap.
 */
export async function awardNewYearSignupPromo(tx, { user, verifiedAt, config = campaignConfig(), creditPromo }) {
    const now = verifiedAt;
    if (!campaignOpen(config, now) || user.role !== 'USER' || user.isBanned ||
        !user.signupPromoRegistrationAt || !user.otpDeliveredByEmail || user.firstEmailVerifiedAt ||
        new Date(user.signupPromoRegistrationAt) < config.startAt ||
        new Date(user.signupPromoRegistrationAt) > now ||
        new Date(user.createdAt) < config.startAt || new Date(user.createdAt) > now) return null;
    const canonical = canonicalPromoEmail(user.email);
    if (!canonical) return null;
    // Campaign-scoped HMAC prevents storing a second plaintext email copy. Key must not rotate.
    const identityHash = createHmac('sha256', config.secret).update(CAMPAIGN_ID + '\0' + canonical).digest('hex');

    const row = await lockCampaign(tx);
    if (!effectiveOpen(row, config, now) || new Date(user.signupPromoRegistrationAt) < row.activatedAt) return null;
    const existing = await tx.signupPromoClaim.findFirst({
        where: { campaignId: CAMPAIGN_ID, OR: [{ userId: user.id }, { identityHash }] },
        select: { id: true },
    });
    if (existing) return null;

    const latest = await tx.signupPromoClaim.findFirst({
        where: { campaignId: CAMPAIGN_ID }, orderBy: { slot: 'desc' }, select: { slot: true },
    });
    const slot = (latest?.slot || 0) + 1;
    if (slot > MAX_CLAIMS) return null;

    // Do not reward an alias of an older account or previously verified address.
    // A legacy account lacks a trustworthy verification timestamp, so old matches
    // are conservatively ineligible even if the earlier account never finished OTP.
    if (canonical.endsWith('@gmail.com')) {
        const localPart = canonical.split('@')[0];
        const aliases = await tx.$queryRaw`
            SELECT 1 FROM "users"
            WHERE id <> ${user.id}
              AND lower(split_part(email, '@', 2)) IN ('gmail.com', 'googlemail.com')
              AND replace(split_part(lower(split_part(email, '@', 1)), '+', 1), '.', '') = ${localPart}
              AND ("createdAt" < ${config.startAt} OR "firstEmailVerifiedAt" IS NOT NULL)
            LIMIT 1
        `;
        if (aliases.length) return null;
    }

    const referenceId = `${CAMPAIGN_ID}:${user.id}`;
    const result = await creditPromo({
        tx, userId: user.id, amount: CREDIT_INR, referenceId, source: 'OFFER',
        description: 'New Year 2027 signup: rental promo credit',
        note: '₹100 rental-only promotional credit, not cash or UPI',
        metadata: { signupPromoCampaign: CAMPAIGN_ID, slot },
        // Jan 7 is the signup cutoff, not an expiry for earned credit.
        expiresAt: null,
    });
    if (result.duplicate || !result.grant?.id) throw new Error('Signup promo grant needs reconciliation.');
    await tx.signupPromoClaim.create({
        data: { campaignId: CAMPAIGN_ID, userId: user.id, identityHash, slot, amount: CREDIT_INR,
            grantId: result.grant.id, referenceId },
    });
    return { amount: CREDIT_INR, slot, campaign: CAMPAIGN_ID };
}

export async function readNewYearSignupPromo(prisma, env = process.env, now = new Date()) {
    const config = campaignConfig(env);
    const row = await prisma.signupPromoCampaign.findUnique({ where: { id: CAMPAIGN_ID } });
    const claims = await prisma.signupPromoClaim.aggregate({
        where: { campaignId: CAMPAIGN_ID }, _count: { _all: true }, _sum: { amount: true },
    });
    const grants = await prisma.promoGrant.aggregate({
        where: { referenceId: { startsWith: CAMPAIGN_ID + ':' } },
        _count: { _all: true }, _sum: { amount: true, remaining: true },
    });
    const claimed = claims._count._all;
    const awardedInr = claims._sum.amount || 0;
    const grantCount = grants._count._all;
    const grantAmount = grants._sum.amount || 0;
    return { id: CAMPAIGN_ID, configured: Boolean(config), active: Boolean(row?.active),
        version: row?.version ?? 0, open: effectiveOpen(row, config, now) && claimed < MAX_CLAIMS,
        canStart: Boolean(row && campaignOpen(config, now) && claimed < MAX_CLAIMS &&
            (!row.identityKeyFingerprint || row.identityKeyFingerprint === keyFingerprint(config))),
        activatedAt: row?.activatedAt || null, lastChangeAt: row?.lastChangeAt || null,
        startAt: config?.startAt || null, endExclusive: END_EXCLUSIVE, creditInr: CREDIT_INR,
        maxClaims: MAX_CLAIMS, maxTotalInr: MAX_TOTAL_INR, claimed, awardedInr, remainingSlots: Math.max(0, MAX_CLAIMS - claimed),
        grantCount, grantAmount, unspentInr: grants._sum.remaining || 0,
        reconciled: grantCount === claimed && grantAmount === awardedInr };
}
