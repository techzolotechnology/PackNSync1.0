import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma, flushVerificationAssetCleanup, queueVerificationAssetCleanup } = vi.hoisted(() => ({
    prisma: {
        wallet: { findUnique: vi.fn() },
        walletTransaction: { count: vi.fn() },
        rentalBooking: { count: vi.fn() },
        hostEarning: { count: vi.fn() },
        $transaction: vi.fn(),
    },
    flushVerificationAssetCleanup: vi.fn(),
    queueVerificationAssetCleanup: vi.fn(),
}));

vi.mock('./prisma.js', () => ({ prisma }));
vi.mock('./verificationAssetCleanup.js', () => ({ flushVerificationAssetCleanup, queueVerificationAssetCleanup }));

const { deleteUserAccount } = await import('./deleteUser.js');

function makeTransaction(assets, legacyVerifications = [], legacyVehicles = []) {
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    return {
        $queryRaw: vi.fn().mockResolvedValue([]),
        verificationAsset: { findMany: vi.fn().mockResolvedValue(assets) },
        verification: { findMany: vi.fn().mockResolvedValue(legacyVerifications) },
        vehicle: { findMany: vi.fn().mockResolvedValue(legacyVehicles) },
        charterInquiry: { deleteMany },
        rentalBooking: { deleteMany },
        payment: { updateMany: vi.fn().mockResolvedValue({ count: 0 }), deleteMany },
        expenseShare: { deleteMany },
        expense: { deleteMany },
        message: { deleteMany },
        pollVote: { deleteMany },
        announcement: { deleteMany },
        rideBooking: { deleteMany },
        user: { delete: vi.fn().mockResolvedValue({ id: 'user-id' }) },
    };
}

describe('deleteUserAccount private KYC cleanup', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.wallet.findUnique.mockResolvedValue(null);
        prisma.walletTransaction.count.mockResolvedValue(0);
        prisma.rentalBooking.count.mockResolvedValue(0);
        prisma.hostEarning.count.mockResolvedValue(0);
        flushVerificationAssetCleanup.mockResolvedValue({ checked: 1, deleted: 1, retrying: 0 });
        queueVerificationAssetCleanup.mockResolvedValue(1);
    });

    it('queues private assets before deleting the user and attempts cleanup after commit', async () => {
        const assets = [{ storageKey: 'pickandsync/verification/asset-key' }];
        const legacyVerificationUrl = '/api/admin/verification-files/1234567890_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg';
        const legacyRcUrl = '/api/admin/rc-files/550e8400-e29b-41d4-a716-446655440000_AB12_1700000000000.png';
        const tx = makeTransaction(assets, [{ documentUrl: legacyVerificationUrl }], [{ rcUrl: legacyRcUrl }]);
        prisma.$transaction.mockImplementation((work) => work(tx));

        await deleteUserAccount('user-id');

        const queued = [
            { storageKey: 'pickandsync/verification/asset-key' },
            { storageKey: 'local-verification:1234567890_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg' },
            { storageKey: 'local-rc:550e8400-e29b-41d4-a716-446655440000_AB12_1700000000000.png' },
        ];
        expect(queueVerificationAssetCleanup).toHaveBeenCalledWith(tx, queued);
        expect(tx.$queryRaw).toHaveBeenCalledOnce();
        expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.verificationAsset.findMany.mock.invocationCallOrder[0]);
        expect(queueVerificationAssetCleanup.mock.invocationCallOrder[0]).toBeLessThan(tx.user.delete.mock.invocationCallOrder[0]);
        expect(flushVerificationAssetCleanup).toHaveBeenCalledWith(queued.map((asset) => asset.storageKey));
    });

    it('skips a cleanup sweep when the account has no private verification files', async () => {
        const tx = makeTransaction([]);
        prisma.$transaction.mockImplementation((work) => work(tx));

        await deleteUserAccount('user-id');

        expect(queueVerificationAssetCleanup).toHaveBeenCalledWith(tx, []);
        expect(flushVerificationAssetCleanup).not.toHaveBeenCalled();
    });
});
