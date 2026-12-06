import { describe, it, expect, beforeEach, vi } from 'vitest';

const tx = {
    $queryRaw: vi.fn(),
    rentalBooking: { findFirst: vi.fn() },
    walletTransaction: { findMany: vi.fn() },
};
const prismaMock = {
    user: { findUnique: vi.fn() },
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
};
vi.mock('./prisma.js', () => ({ prisma: prismaMock }));
const notifyUser = vi.fn();
vi.mock('./notify.js', () => ({ notifyUser }));
const creditPromo = vi.fn();
vi.mock('./wallet.js', () => ({ creditPromo }));

const { generateCode, grantReferralRewards, reconcileReferralRewards, referralRewardAmount, findReferrerId } = await import('./referrals.js');
const referee = { id: 'friend', name: 'Asha', referredById: 'host' };

describe('referrals', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        delete process.env.REFERRAL_REWARD_INR;
        prismaMock.$transaction.mockImplementation((callback) => callback(tx));
        tx.$queryRaw.mockResolvedValue([referee]);
        tx.rentalBooking.findFirst.mockResolvedValue({ id: 'paid-booking' });
        tx.walletTransaction.findMany.mockResolvedValue([]);
        creditPromo.mockResolvedValue({ duplicate: false });
        notifyUser.mockResolvedValue(null);
    });

    it('generates unambiguous codes of the requested length', () => {
        const code = generateCode(10);
        expect(code).toMatch(/^[A-HJKMNP-Z2-9]{10}$/);
    });

    it('defaults to a ₹100 reward and can be disabled', () => {
        expect(referralRewardAmount()).toBe(100);
        process.env.REFERRAL_REWARD_INR = '0';
        expect(referralRewardAmount()).toBe(0);
    });

    it('credits both wallets in the same transaction for a paid rental', async () => {
        expect(await grantReferralRewards('friend')).toBe(2);
        expect(tx.rentalBooking.findFirst).toHaveBeenCalledWith({
            where: { renterId: 'friend', status: 'PAID' }, select: { id: true },
        });
        expect(creditPromo).toHaveBeenNthCalledWith(1, expect.objectContaining({ userId: 'friend', amount: 100, referenceId: 'referral_friend_referee', tx }));
        expect(creditPromo).toHaveBeenNthCalledWith(2, expect.objectContaining({ userId: 'host', amount: 100, referenceId: 'referral_friend_referrer', tx }));
        expect(notifyUser).toHaveBeenCalledTimes(2);
    });

    it('skips users without a paid booking or a valid referral', async () => {
        tx.rentalBooking.findFirst.mockResolvedValue(null);
        expect(await grantReferralRewards('friend')).toBe(0);
        tx.$queryRaw.mockResolvedValue([]);
        expect(await grantReferralRewards('solo')).toBe(0);
        expect(creditPromo).not.toHaveBeenCalled();
    });

    it('repairs only the missing credit and skips later duplicates', async () => {
        prismaMock.$queryRaw.mockResolvedValueOnce([{ id: 'friend' }]).mockResolvedValueOnce([]);
        tx.walletTransaction.findMany.mockResolvedValueOnce([{ amount: 80, referenceId: 'referral_friend_referee' }]);
        expect(await reconcileReferralRewards()).toBe(1);
        expect(creditPromo).toHaveBeenCalledTimes(1);
        expect(creditPromo).toHaveBeenCalledWith(expect.objectContaining({ userId: 'host', amount: 80 }));
        expect(notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 'host' }));
        expect(await reconcileReferralRewards()).toBe(0);

        tx.walletTransaction.findMany.mockResolvedValue([
            { amount: 80, referenceId: 'referral_friend_referee' },
            { amount: 80, referenceId: 'referral_friend_referrer' },
        ]);
        expect(await grantReferralRewards('friend')).toBe(0);
        expect(creditPromo).toHaveBeenCalledTimes(1);
        expect(notifyUser).toHaveBeenCalledTimes(1);
    });

    it('sends no notifications when the second credit fails and the transaction rolls back', async () => {
        creditPromo.mockResolvedValueOnce({ duplicate: false }).mockRejectedValueOnce(new Error('Wallet is busy'));
        await expect(grantReferralRewards('friend')).rejects.toThrow('Wallet is busy');
        expect(notifyUser).not.toHaveBeenCalled();
    });

    it('ignores malformed or banned referral codes', async () => {
        expect(await findReferrerId('<script>')).toBeNull();
        prismaMock.user.findUnique.mockResolvedValue({ id: 'bad', isBanned: true });
        expect(await findReferrerId('ABCD2345')).toBeNull();
        prismaMock.user.findUnique.mockResolvedValue({ id: 'good', isBanned: false });
        expect(await findReferrerId('abcd2345')).toBe('good');
    });
});
