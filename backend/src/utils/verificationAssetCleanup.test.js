import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma, deleteVerificationAsset } = vi.hoisted(() => ({
    prisma: { verificationAssetCleanup: { createMany: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), updateMany: vi.fn() } },
    deleteVerificationAsset: vi.fn(),
}));

vi.mock('./prisma.js', () => ({ prisma }));
vi.mock('./verificationAssets.js', () => ({ deleteVerificationAsset }));

const { flushVerificationAssetCleanup, queueVerificationAssetCleanup } = await import('./verificationAssetCleanup.js');

describe('private verification asset cleanup', () => {
    beforeEach(() => vi.clearAllMocks());

    it('queues unique storage keys without logging or returning them', async () => {
        prisma.verificationAssetCleanup.createMany.mockResolvedValue({ count: 1 });
        const tx = { verificationAssetCleanup: prisma.verificationAssetCleanup };

        await expect(queueVerificationAssetCleanup(tx, [
            { storageKey: 'private-a' }, { storageKey: 'private-a' }, { storageKey: null },
        ])).resolves.toBe(1);

        expect(prisma.verificationAssetCleanup.createMany).toHaveBeenCalledWith({
            data: [{ storageKey: 'private-a' }], skipDuplicates: true,
        });
    });

    it('deletes successful assets and removes their durable queue rows', async () => {
        prisma.verificationAssetCleanup.findMany.mockResolvedValue([{ id: 'cleanup-id', storageKey: 'private-a', attempts: 0 }]);
        deleteVerificationAsset.mockResolvedValue(undefined);
        prisma.verificationAssetCleanup.deleteMany.mockResolvedValue({ count: 1 });

        await expect(flushVerificationAssetCleanup(['private-a'])).resolves.toEqual({ checked: 1, deleted: 1, retrying: 0 });
        expect(prisma.verificationAssetCleanup.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ storageKey: { in: ['private-a'] } }), take: 100,
        }));
        expect(prisma.verificationAssetCleanup.deleteMany).toHaveBeenCalledWith({ where: { id: 'cleanup-id' } });
    });

    it('keeps failed deletions queued with a bounded retry time', async () => {
        prisma.verificationAssetCleanup.findMany.mockResolvedValue([{ id: 'cleanup-id', storageKey: 'private-a', attempts: 1 }]);
        deleteVerificationAsset.mockRejectedValue(new Error('provider detail must not escape'));
        prisma.verificationAssetCleanup.updateMany.mockResolvedValue({ count: 1 });

        await expect(flushVerificationAssetCleanup()).resolves.toEqual({ checked: 1, deleted: 0, retrying: 1 });
        expect(prisma.verificationAssetCleanup.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'cleanup-id' },
            data: expect.objectContaining({ attempts: { increment: 1 }, lastAttemptAt: expect.any(Date), nextAttemptAt: expect.any(Date) }),
        }));
        expect(prisma.verificationAssetCleanup.deleteMany).not.toHaveBeenCalled();
    });
});
