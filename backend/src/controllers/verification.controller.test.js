import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { notifyUser } from '../utils/notify.js';
import { submitVerification } from './verification.controller.js';

vi.mock('node:fs/promises', () => ({ default: { unlink: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../utils/prisma.js', () => ({ prisma: { verification: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() } } }));
vi.mock('../utils/cloudinary.js', () => ({
    cloudinary: { uploader: { upload: vi.fn(), destroy: vi.fn() } },
    isCloudinaryConfigured: vi.fn(),
}));
vi.mock('../utils/notify.js', () => ({ notifyUser: vi.fn() }));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({ sanitizeVerificationUpload: vi.fn().mockResolvedValue(undefined) }));

describe('private identity document submission', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        isCloudinaryConfigured.mockReturnValue(true);
        cloudinary.uploader.upload.mockResolvedValue({ public_id: 'private/kyc-doc' });
        prisma.verification.findFirst.mockResolvedValue({ id: 'verification-1', status: 'PENDING', digiLockerId: null });
        prisma.verification.update.mockResolvedValue({
            id: 'verification-1', documentType: 'PAN_FRONT', status: 'PENDING', rejectionReason: null,
            createdAt: new Date('2026-12-01T00:00:00Z'), documentUrl: '/api/admin/verification-documents/verification-1',
            digiLockerId: 'cloudinary://private/kyc-doc',
        });
    });

    it('requires explicit consent before storing an identity image', async () => {
        const req = { body: { documentType: 'PAN_FRONT', consent: 'false' }, user: { id: 'user-1' }, file: { path: 'temp.jpg' } };
        await expect(submitVerification(req, { status: vi.fn(), json: vi.fn() })).rejects.toMatchObject({ statusCode: 400 });
        expect(cloudinary.uploader.upload).not.toHaveBeenCalled();
    });

    it('does not return the private storage reference or admin image URL to the user', async () => {
        const payload = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { path: 'temp.jpg' } };
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await submitVerification(payload, res);
        const result = res.json.mock.calls[0][0].data;
        expect(result).toMatchObject({ id: 'verification-1', documentType: 'PAN_FRONT', status: 'PENDING' });
        expect(result).not.toHaveProperty('digiLockerId');
        expect(result).not.toHaveProperty('documentUrl');
        expect(notifyUser).toHaveBeenCalledOnce();
    });
});
