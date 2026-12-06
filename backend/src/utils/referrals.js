import { randomBytes } from 'crypto';
import { prisma } from './prisma.js';
import { creditPromo } from './wallet.js';
import { notifyUser } from './notify.js';

/** Promo credit (INR) for both referrer and referee. 0 disables rewards. */
export function referralRewardAmount() {
    const value = Number(process.env.REFERRAL_REWARD_INR ?? 100);
    return Number.isFinite(value) && value > 0 ? value : 0;
}

export function frontendBase() {
    return (process.env.FRONTEND_URL || 'https://pickandsync.com').replace(/\/$/, '');
}

/** Short, URL-safe, unambiguous code (no 0/O/1/I/L). */
export function generateCode(length = 8) {
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const bytes = randomBytes(length);
    let code = '';
    for (let i = 0; i < length; i += 1) code += alphabet[bytes[i] % alphabet.length];
    return code;
}

/** Return the user's referral code, creating one on first use. */
export async function ensureReferralCode(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
    if (user?.referralCode) return user.referralCode;

    for (let attempt = 0; attempt < 5; attempt += 1) {
        const code = generateCode();
        try {
            // Only set it if still empty, so two concurrent calls agree on one code.
            const updated = await prisma.user.updateMany({
                where: { id: userId, referralCode: null },
                data: { referralCode: code },
            });
            if (updated.count === 1) return code;
            const current = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
            if (current?.referralCode) return current.referralCode;
        } catch (err) {
            if (err.code !== 'P2002') throw err; // code collision: try another
        }
    }
    throw new Error('Could not generate a referral code.');
}

/** Resolve a referral code to the referrer's id (null when invalid). */
export async function findReferrerId(code) {
    const clean = String(code || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,16}$/.test(clean)) return null;
    const referrer = await prisma.user.findUnique({ where: { referralCode: clean }, select: { id: true, isBanned: true } });
    return referrer && !referrer.isBanned ? referrer.id : null;
}

// Keep the original references so retries can repair a partial credit without paying twice.
export async function grantReferralRewards(refereeId) {
    const configuredAmount = referralRewardAmount();
    if (!configuredAmount) return 0;

    const notifications = await prisma.$transaction(async (tx) => {
        // Serialize retries for this invite while permitting foreign-key checks from other credits.
        const [referee] = await tx.$queryRaw`
            SELECT id, name, "referredById"
            FROM "users"
            WHERE id = ${refereeId} AND "referredById" <> id
            FOR NO KEY UPDATE
        `;
        if (!referee) return [];

        const paidBooking = await tx.rentalBooking.findFirst({
            where: { renterId: referee.id, status: 'PAID' },
            select: { id: true },
        });
        if (!paidBooking) return [];

        const refereeReference = `referral_${referee.id}_referee`;
        const referrerReference = `referral_${referee.id}_referrer`;
        const credited = await tx.walletTransaction.findMany({
            where: { referenceId: { in: [referrerReference, refereeReference] }, type: 'ADJUST', status: 'SUCCESS' },
            orderBy: { createdAt: 'asc' },
            select: { amount: true, referenceId: true },
        });
        const paidReferences = new Set(credited.map(({ referenceId }) => referenceId));
        const amount = credited[0]?.amount ?? configuredAmount;
        const rewards = [
            {
                credit: {
                    userId: referee.id,
                    referenceId: refereeReference,
                    description: 'Referral reward: welcome credit',
                    metadata: { referrerId: referee.referredById },
                },
                title: `₹${amount} credit added`,
                body: 'Thanks for booking! Your referral credit is in your wallet for your next trip.',
            },
            {
                credit: {
                    userId: referee.referredById,
                    referenceId: referrerReference,
                    description: `Referral reward: ${referee.name} made their first booking`,
                    metadata: { refereeId: referee.id },
                },
                title: `You earned ₹${amount}`,
                body: `${referee.name} made their first booking with your invite. Credit added to your wallet.`,
            },
        ];
        // Always acquire wallet locks in the same order, including when invites share a wallet.
        rewards.sort((a, b) => a.credit.userId.localeCompare(b.credit.userId));
        const notices = [];
        for (const { credit, title, body } of rewards) {
            if (paidReferences.has(credit.referenceId)) continue;
            const { duplicate } = await creditPromo({ ...credit, amount, source: 'REFERRAL', tx });
            if (!duplicate) {
                notices.push({ userId: credit.userId, type: 'SYSTEM', title, body, data: { referral: true } });
            }
        }
        return notices;
    });

    await Promise.allSettled(notifications.map((notice) => notifyUser(notice)));
    return notifications.length;
}

let referralSweepCursor = '';

export async function reconcileReferralRewards() {
    if (!referralRewardAmount()) return 0;

    // A successful historical wallet entry also counts if the promo was already spent.
    const candidates = await prisma.$queryRaw`
        SELECT u.id
        FROM "users" u
        WHERE u.id > ${referralSweepCursor}
          AND u."referredById" <> u.id
          AND EXISTS (
              SELECT 1 FROM "rental_bookings" b WHERE b."renterId" = u.id AND b.status = 'PAID'
          )
          AND (
              NOT EXISTS (
                  SELECT 1 FROM "wallet_transactions" w
                  WHERE w."referenceId" = 'referral_' || u.id || '_referee'
                    AND w.type = 'ADJUST' AND w.status = 'SUCCESS'
              )
              OR NOT EXISTS (
                  SELECT 1 FROM "wallet_transactions" w
                  WHERE w."referenceId" = 'referral_' || u.id || '_referrer'
                    AND w.type = 'ADJUST' AND w.status = 'SUCCESS'
              )
          )
        ORDER BY u.id
        LIMIT 50
    `;
    referralSweepCursor = candidates.at(-1)?.id ?? '';
    let credited = 0;
    for (const { id } of candidates) {
        try {
            credited += await grantReferralRewards(id);
        } catch (error) {
            console.error('[referral sweep] reward retry failed', error?.code || error?.name);
        }
    }
    return credited;
}
