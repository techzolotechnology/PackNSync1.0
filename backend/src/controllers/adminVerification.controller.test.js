import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { approveVerification } from './adminVerification.controller.js';

vi.mock('../utils/prisma.js', () => ({ prisma: {
    $transaction: vi.fn(), verification: { findUnique: vi.fn(), update: vi.fn() },
    vehicle: { findFirst: vi.fn(), update: vi.fn() }, rentalListing: { updateMany: vi.fn() },
} }));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: { uploader: { destroy: vi.fn() }, utils: { private_download_url: vi.fn() } }, isCloudinaryConfigured: vi.fn() }));
vi.mock('../utils/notify.js', () => ({ notifyUser: vi.fn() }));
vi.mock('../utils/audit.js', () => ({ logAdminAction: vi.fn() }));

describe('admin identity document review', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.$transaction.mockImplementation((work) => work(prisma));
        prisma.verification.findUnique.mockResolvedValue({
            id: 'doc-1', userId: 'user-1', documentType: 'RC', documentNumber: 'HR01AB1234',
            status: 'PENDING', digiLockerId: 'cloudinary://private/doc', documentUrl: '/api/admin/verification-documents/doc-1',
            user: { id: 'user-1', name: 'Host' },
        });
        prisma.vehicle.findFirst.mockResolvedValue({ id: 'vehicle-1', images: ['front', 'side', 'rear'] });
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'ok' });
        isCloudinaryConfigured.mockReturnValue(true);
        prisma.verification.update.mockResolvedValue({ id: 'doc-1', documentType: 'RC', status: 'VERIFIED', verifiedAt: new Date() });
    });

    it('does not approve an RC until three vehicle photos exist', async () => {
        prisma.vehicle.findFirst.mockResolvedValue({ id: 'vehicle-1', images: ['front'] });
        await expect(approveVerification({ params: { id: 'doc-1' } }, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
        expect(prisma.verification.update).not.toHaveBeenCalled();
    });

    it('does not record a review decision when secure deletion is unavailable', async () => {
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'error' });
        await expect(approveVerification({ params: { id: 'doc-1' } }, {})).rejects.toMatchObject({ statusCode: 503 });
        expect(prisma.verification.update).not.toHaveBeenCalled();
        expect(prisma.vehicle.update).not.toHaveBeenCalled();
    });
});
