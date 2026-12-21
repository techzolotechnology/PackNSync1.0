import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from './prisma.js';
import { notifyUser } from './notify.js';
import { deletePrivateVerificationDocument } from './privateVerificationDocuments.js';
import { expirePendingVerificationDocuments, VERIFICATION_PENDING_RETENTION_DAYS } from './verificationRetention.js';
import { cloudinary, isCloudinaryConfigured } from './cloudinary.js';

vi.mock('./prisma.js', () => ({ prisma: {
    verification: { findMany: vi.fn(), updateMany: vi.fn() },
    privateDocumentCleanup: { findMany: vi.fn(), deleteMany: vi.fn() },
    vehicle: { findMany: vi.fn(), updateMany: vi.fn() },
    rentalListing: { updateMany: vi.fn() },
} }));
vi.mock('./notify.js', () => ({ notifyUser: vi.fn() }));
vi.mock('./cloudinary.js', () => ({
    cloudinary: { uploader: { destroy: vi.fn() } }, isCloudinaryConfigured: vi.fn(),
}));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({ removeVerificationUpload: vi.fn(() => true) }));

describe('pending KYC document retention', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.verification.findMany.mockResolvedValue([]);
        prisma.verification.updateMany.mockResolvedValue({ count: 1 });
        prisma.privateDocumentCleanup.findMany.mockResolvedValue([]);
        prisma.privateDocumentCleanup.deleteMany.mockResolvedValue({ count: 1 });
        prisma.vehicle.findMany.mockResolvedValue([]);
        prisma.vehicle.updateMany.mockResolvedValue({ count: 1 });
        prisma.rentalListing.updateMany.mockResolvedValue({ count: 1 });
        isCloudinaryConfigured.mockReturnValue(true);
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'ok' });
    });

    it('uses a 30-day limit and marks old pending records expired before cleanup', async () => {
        const now = new Date('2026-12-16T12:00:00Z');
        prisma.verification.findMany
            .mockResolvedValueOnce([{ id: 'doc-1', userId: 'u1', documentType: 'AADHAAR_FRONT', digiLockerId: 'cloudinary://private/a', documentUrl: '/api/admin/verification-documents/doc-1' }])
            .mockResolvedValueOnce([{ id: 'doc-1', status: 'EXPIRED', digiLockerId: 'cloudinary://private/a', documentUrl: '/api/admin/verification-documents/doc-1' }]);

        const result = await expirePendingVerificationDocuments(now);

        expect(VERIFICATION_PENDING_RETENTION_DAYS).toBe(30);
        expect(prisma.verification.findMany.mock.calls[0][0].where.createdAt.lte)
            .toEqual(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000));
        expect(prisma.verification.updateMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
            where: { id: 'doc-1', status: 'PENDING' }, data: expect.objectContaining({ status: 'EXPIRED' }),
        }));
        expect(cloudinary.uploader.destroy).toHaveBeenCalledOnce();
        expect(prisma.verification.updateMany).toHaveBeenNthCalledWith(2, expect.objectContaining({
            where: { id: 'doc-1', status: 'EXPIRED' }, data: { documentUrl: null, digiLockerId: null },
        }));
        expect(result).toEqual({ markedExpired: 1, deleted: 1, pendingDeletion: 0 });
        expect(notifyUser).toHaveBeenCalledOnce();
    });

    it('leaves storage references intact so a failed deletion is retried', async () => {
        prisma.verification.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: 'doc-2', status: 'EXPIRED', digiLockerId: 'cloudinary://private/b', documentUrl: '/api/admin/verification-documents/doc-2' }]);
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'error' });

        const result = await expirePendingVerificationDocuments(new Date());

        expect(prisma.verification.updateMany).not.toHaveBeenCalled();
        expect(result).toEqual({ markedExpired: 0, deleted: 0, pendingDeletion: 1 });
    });

    it('does not delete a submission if a reviewer changed its status first', async () => {
        prisma.verification.findMany.mockResolvedValueOnce([{ id: 'doc-3', userId: 'u3', documentType: 'PAN_FRONT', digiLockerId: 'cloudinary://private/c' }]);
        prisma.verification.updateMany.mockResolvedValueOnce({ count: 0 });

        const result = await expirePendingVerificationDocuments(new Date());

        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
        expect(notifyUser).not.toHaveBeenCalled();
        expect(result).toEqual({ markedExpired: 0, deleted: 0, pendingDeletion: 0 });
    });

    it('retries cleanup of decided documents without changing their review status', async () => {
        prisma.verification.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
            { id: 'approved', status: 'VERIFIED', digiLockerId: 'cloudinary://private/a' },
            { id: 'rejected', status: 'REJECTED', digiLockerId: 'cloudinary://private/b' },
        ]);
        const result = await expirePendingVerificationDocuments(new Date());
        expect(prisma.verification.findMany.mock.calls[1][0].where.status.in).toEqual(['EXPIRED', 'VERIFIED', 'REJECTED', 'WITHDRAWN']);
        expect(prisma.verification.updateMany).toHaveBeenCalledWith({ where: { id: 'approved', status: 'VERIFIED' }, data: { documentUrl: null, digiLockerId: null } });
        expect(prisma.verification.updateMany).toHaveBeenCalledWith({ where: { id: 'rejected', status: 'REJECTED' }, data: { documentUrl: null, digiLockerId: null } });
        expect(result.deleted).toBe(2);
    });

    it('deactivates host listings when an RC review expires', async () => {
        prisma.verification.findMany
            .mockResolvedValueOnce([{ id: 'rc-1', userId: 'host', documentType: 'RC', documentNumber: 'HR26AB1234', digiLockerId: 'cloudinary://private/rc' }])
            .mockResolvedValueOnce([]);
        prisma.vehicle.findMany.mockResolvedValue([{ id: 'vehicle-1' }]);

        await expirePendingVerificationDocuments(new Date());

        expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['vehicle-1'] } }, data: { isVerified: false, rcUrl: null } });
        expect(prisma.rentalListing.updateMany).toHaveBeenCalledWith({ where: { vehicleId: { in: ['vehicle-1'] } }, data: { isActive: false } });
    });

    it('accepts Cloudinary not-found as already deleted', async () => {
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'not found' });
        await expect(deletePrivateVerificationDocument({ digiLockerId: 'cloudinary://private/a' })).resolves.toBe(true);
    });

    it('retries and removes orphaned private uploads from the durable cleanup queue', async () => {
        prisma.privateDocumentCleanup.findMany.mockResolvedValueOnce([{
            id: 'cleanup-1', storageProvider: 'CLOUDINARY_CLEANUP', storageReference: 'cloudinary://private/orphan',
        }]);

        const result = await expirePendingVerificationDocuments(new Date());

        expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('private/orphan', {
            resource_type: 'image', type: 'authenticated',
        });
        expect(prisma.privateDocumentCleanup.deleteMany).toHaveBeenCalledWith({ where: { id: 'cleanup-1' } });
        expect(result).toEqual({ markedExpired: 0, deleted: 1, pendingDeletion: 0 });
    });

    it('leaves active uploads alone and only sweeps stale pre-upload reservations', async () => {
        const now = new Date('2026-12-20T12:00:00Z');
        await expirePendingVerificationDocuments(now);
        expect(prisma.privateDocumentCleanup.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { OR: [
                { storageProvider: 'CLOUDINARY_CLEANUP' },
                { storageProvider: 'CLOUDINARY_UPLOADING', createdAt: { lte: new Date(now.getTime() - 60 * 60 * 1000) } },
            ] },
        }));
    });

    it('retries every expired file even when the pending-expiry batch is capped', async () => {
        prisma.verification.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(Array.from({ length: 55 }, (_, i) => ({
                id: `doc-${i}`, status: 'EXPIRED', digiLockerId: `cloudinary://private/${i}`, documentUrl: `/api/admin/verification-documents/${i}`,
            })));

        const result = await expirePendingVerificationDocuments(new Date(), 50);

        expect(cloudinary.uploader.destroy).toHaveBeenCalledTimes(55);
        expect(result).toEqual({ markedExpired: 0, deleted: 55, pendingDeletion: 0 });
        expect(prisma.verification.findMany.mock.calls[1][0]).not.toHaveProperty('take');
    });

    it('keeps failed verification deletions visible when a separate orphan deletion succeeds', async () => {
        prisma.verification.findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: 'expired-doc', status: 'EXPIRED', digiLockerId: 'cloudinary://private/expired' }]);
        prisma.privateDocumentCleanup.findMany.mockResolvedValueOnce([{
            id: 'orphan-1', storageProvider: 'CLOUDINARY_CLEANUP', storageReference: 'cloudinary://private/orphan',
        }]);
        cloudinary.uploader.destroy
            .mockResolvedValueOnce({ result: 'error' })
            .mockResolvedValueOnce({ result: 'ok' });

        const result = await expirePendingVerificationDocuments(new Date());

        expect(result).toEqual({ markedExpired: 0, deleted: 1, pendingDeletion: 1 });
        expect(prisma.verification.updateMany).not.toHaveBeenCalled();
        expect(prisma.privateDocumentCleanup.deleteMany).toHaveBeenCalledWith({ where: { id: 'orphan-1' } });
    });
});
