import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { notifyUser } from '../utils/notify.js';
import { submitVerification, uploadRcForOcr, withdrawVerification } from './verification.controller.js';

const { uploadedBufferSnapshots } = vi.hoisted(() => ({ uploadedBufferSnapshots: [] }));

vi.mock('../utils/prisma.js', () => ({ prisma: {
    $transaction: vi.fn(), $queryRaw: vi.fn(),
    verification: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    policyAcceptance: { findFirst: vi.fn(), create: vi.fn() },
    vehicle: { findFirst: vi.fn(), updateMany: vi.fn() },
    privateDocumentCleanup: { create: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
} }));
vi.mock('../utils/cloudinary.js', () => ({
    cloudinary: { uploader: {
        upload_stream: vi.fn((_options, callback) => ({ end: vi.fn((buffer) => {
            uploadedBufferSnapshots.push(Buffer.from(buffer));
            callback(null, { public_id: 'private/kyc-doc' });
        }) })),
        destroy: vi.fn(),
    } },
    isCloudinaryConfigured: vi.fn(),
}));
vi.mock('../utils/notify.js', () => ({ notifyUser: vi.fn() }));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({
    sanitizeVerificationUpload: vi.fn().mockImplementation(() => Promise.resolve(Buffer.from('sanitized-image'))),
    validateAadhaarRedactionMasks: vi.fn((value) => {
        if (!value) throw Object.assign(new Error('Add Aadhaar redaction masks.'), { statusCode: 400 });
        return JSON.parse(value);
    }),
}));

describe('private identity document submission', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        uploadedBufferSnapshots.length = 0;
        prisma.$transaction.mockImplementation(fn => fn(prisma));
        prisma.privateDocumentCleanup.updateMany.mockResolvedValue({ count: 1 });
        prisma.privateDocumentCleanup.deleteMany.mockResolvedValue({ count: 1 });
        cloudinary.uploader.destroy.mockResolvedValue({ result: "ok" });
        isCloudinaryConfigured.mockReturnValue(true);
        prisma.verification.findFirst.mockResolvedValue({ id: 'old', status: 'REJECTED', digiLockerId: null });
        prisma.verification.updateMany.mockResolvedValue({ count: 1 });
        prisma.policyAcceptance.findFirst.mockResolvedValue(null);
        prisma.verification.create.mockResolvedValue({
            id: 'verification-1', documentType: 'PAN_FRONT', status: 'PENDING', rejectionReason: null,
            createdAt: new Date('2026-12-01T00:00:00Z'), documentUrl: '/api/admin/verification-documents/verification-1',
            digiLockerId: 'cloudinary://private/kyc-doc',
        });
    });

    it.each(['PENDING', 'VERIFIED'])('protects a %s image from replacement', async status => {
        prisma.verification.findFirst.mockResolvedValueOnce({ status });
        const req = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        await expect(submitVerification(req, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.verification.create).not.toHaveBeenCalled();
        expect(prisma.verification.update).not.toHaveBeenCalled();
        expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('private/kyc-doc', expect.objectContaining({ type: 'authenticated' }));
    });

    it('requires explicit consent before storing an identity image', async () => {
        const req = { body: { documentType: 'PAN_FRONT', consent: 'false' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        await expect(submitVerification(req, { status: vi.fn(), json: vi.fn() })).rejects.toMatchObject({ statusCode: 400 });
        expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
    });

    it('requires number and QR redaction geometry before accepting an Aadhaar image', async () => {
        const req = { body: { documentType: 'AADHAAR_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        await expect(submitVerification(req, {})).rejects.toMatchObject({ statusCode: 400 });
        expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
    });

    it('passes Aadhaar masks to the server image sanitizer before private storage', async () => {
        const redactionMasks = [
            { x: 0.1, y: 0.2, width: 0.4, height: 0.04 },
            { x: 0.6, y: 0.4, width: 0.2, height: 0.2 },
        ];
        const sourceBuffer = Buffer.from('synthetic-image');
        const req = { body: { documentType: 'AADHAAR_FRONT', consent: 'true', redactionMasks: JSON.stringify(redactionMasks) }, user: { id: 'user-1' }, file: { buffer: sourceBuffer } };
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await submitVerification(req, res);
        const { sanitizeVerificationUpload } = await import('../middleware/verificationUpload.middleware.js');
        expect(sanitizeVerificationUpload).toHaveBeenCalledWith(sourceBuffer, redactionMasks);
        expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(expect.objectContaining({
            folder: 'packandsync/verification', public_id: expect.any(String),
            resource_type: 'image', type: 'authenticated',
        }), expect.any(Function));
        expect(cloudinary.uploader.upload_stream.mock.results[0].value.end).toHaveBeenCalledOnce();
        expect(uploadedBufferSnapshots[0]).toEqual(Buffer.from('sanitized-image'));
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
    });

    it('clears raw upload bytes and does not create a review row when private storage fails', async () => {
        cloudinary.uploader.upload_stream.mockImplementationOnce((_options, callback) => ({
            end: vi.fn(() => callback(new Error('synthetic provider failure'))),
        }));
        const sourceBuffer = Buffer.from('synthetic-identity-image');
        const req = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: sourceBuffer } };

        await expect(submitVerification(req, {})).rejects.toThrow('synthetic provider failure');
        expect(prisma.verification.create).not.toHaveBeenCalled();
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
    });

    it('retains a pre-upload cleanup reference if an upload cannot be deleted after a DB failure', async () => {
        let transactionCount = 0;
        prisma.$transaction.mockImplementation(async (fn) => {
            transactionCount += 1;
            if (transactionCount === 2) throw new Error('synthetic database write failure');
            return fn(prisma);
        });
        cloudinary.uploader.destroy.mockRejectedValueOnce(new Error('synthetic storage deletion failure'));
        const sourceBuffer = Buffer.from('synthetic-identity-image');
        const req = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: sourceBuffer } };

        await expect(submitVerification(req, {})).rejects.toThrow('synthetic database write failure');
        expect(prisma.privateDocumentCleanup.create).toHaveBeenCalledWith({ data: expect.objectContaining({
            storageProvider: 'CLOUDINARY_UPLOADING', storageReference: expect.stringMatching(/^cloudinary:\/\/packandsync\/verification\//),
        }) });
        expect(prisma.privateDocumentCleanup.updateMany).toHaveBeenCalledWith({
            where: { id: expect.any(String), storageProvider: 'CLOUDINARY_UPLOADING' },
            data: { storageProvider: 'CLOUDINARY_CLEANUP', storageReference: 'cloudinary://private/kyc-doc' },
        });
        expect(prisma.privateDocumentCleanup.deleteMany).not.toHaveBeenCalled();
        expect(sourceBuffer.every((byte) => byte === 0)).toBe(true);
    });

    it('does not return the private storage reference or admin image URL to the user', async () => {
        const payload = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await submitVerification(payload, res);
        const result = res.json.mock.calls[0][0].data;
        expect(result).toMatchObject({ id: 'verification-1', documentType: 'PAN_FRONT', status: 'PENDING' });
        expect(result).not.toHaveProperty('digiLockerId');
        expect(result).not.toHaveProperty('documentUrl');
        expect(prisma.verification.create.mock.calls[0][0].data.createdAt).toBeInstanceOf(Date);
        const { id, documentUrl } = prisma.verification.create.mock.calls[0][0].data;
        expect(id).toBeTruthy();
        expect(id).not.toBe('old');
        expect(documentUrl).toBe('/api/admin/verification-documents/' + id);
        expect(notifyUser).toHaveBeenCalledOnce();
        expect(prisma.policyAcceptance.create).toHaveBeenCalledWith({
            data: { userId: 'user-1', policyType: 'VERIFICATION_DOCUMENT_REVIEW', policyVersion: '1.2' },
        });
    });

    it('does not create duplicate consent records when the current version is already accepted', async () => {
        prisma.policyAcceptance.findFirst.mockResolvedValue({ id: 'consent-1' });
        const req = { body: { documentType: 'PAN_FRONT', consent: 'true' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await submitVerification(req, res);
        expect(prisma.policyAcceptance.findFirst).toHaveBeenCalledWith({
            where: { userId: 'user-1', policyType: 'VERIFICATION_DOCUMENT_REVIEW', policyVersion: '1.2' },
        });
        expect(prisma.policyAcceptance.create).not.toHaveBeenCalled();
    });

    it('requires consent before accepting a host vehicle registration document', async () => {
        const req = { body: { licensePlate: 'HR26AB1234', consent: 'false' }, user: { id: 'user-1' }, file: { buffer: Buffer.from('synthetic-image') } };
        await expect(uploadRcForOcr(req, { status: vi.fn(), json: vi.fn() })).rejects.toMatchObject({ statusCode: 400 });
        expect(prisma.vehicle.findFirst).not.toHaveBeenCalled();
        expect(cloudinary.uploader.upload_stream).not.toHaveBeenCalled();
    });

    it('lets an owner withdraw a pending document and deletes its private photo', async () => {
        prisma.verification.findFirst.mockResolvedValue({
            id: 'verification-pending', userId: 'user-1', documentType: 'PAN_FRONT', status: 'PENDING',
            documentUrl: '/api/admin/verification-documents/verification-pending', digiLockerId: 'cloudinary://private/kyc-doc',
        });
        const res = { json: vi.fn() };

        await withdrawVerification({ params: { id: 'verification-pending' }, user: { id: 'user-1' } }, res);

        expect(prisma.verification.updateMany).toHaveBeenNthCalledWith(1, {
            where: { id: 'verification-pending', userId: 'user-1', status: 'PENDING' },
            data: { status: 'WITHDRAWN', rejectionReason: null, verifiedAt: null },
        });
        expect(cloudinary.uploader.destroy).toHaveBeenCalledWith('private/kyc-doc', { resource_type: 'image', type: 'authenticated' });
        expect(prisma.verification.updateMany).toHaveBeenNthCalledWith(2, {
            where: { id: 'verification-pending', userId: 'user-1', status: 'WITHDRAWN' },
            data: { documentUrl: null, digiLockerId: null },
        });
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            data: { id: 'verification-pending', documentType: 'PAN_FRONT', status: 'WITHDRAWN', deletionPending: false },
        }));
    });

    it('retains private storage references when withdrawal deletion fails for the retention retry', async () => {
        prisma.verification.findFirst.mockResolvedValue({
            id: 'verification-pending', userId: 'user-1', documentType: 'PAN_FRONT', status: 'PENDING',
            documentUrl: '/api/admin/verification-documents/verification-pending', digiLockerId: 'cloudinary://private/kyc-doc',
        });
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'error' });
        const res = { json: vi.fn() };

        await withdrawVerification({ params: { id: 'verification-pending' }, user: { id: 'user-1' } }, res);

        expect(prisma.verification.updateMany).toHaveBeenCalledOnce();
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            data: { id: 'verification-pending', documentType: 'PAN_FRONT', status: 'WITHDRAWN', deletionPending: true },
        }));
    });

    it('clears the matching pending RC reference from the owner vehicle', async () => {
        prisma.verification.findFirst.mockResolvedValue({
            id: 'rc-pending', userId: 'user-1', documentType: 'RC', documentNumber: 'HR26AB1234', status: 'PENDING',
            documentUrl: '/api/admin/verification-documents/rc-pending', digiLockerId: 'cloudinary://private/rc',
        });
        const res = { json: vi.fn() };

        await withdrawVerification({ params: { id: 'rc-pending' }, user: { id: 'user-1' } }, res);

        expect(prisma.vehicle.updateMany).toHaveBeenCalledWith({
            where: { ownerId: 'user-1', licensePlate: 'HR26AB1234', rcUrl: '/api/admin/verification-documents/rc-pending' },
            data: { rcUrl: null, isVerified: false },
        });
    });

    it('does not allow a different user or a reviewer to withdraw a submission', async () => {
        prisma.verification.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'verification-pending', status: 'VERIFIED' });

        await expect(withdrawVerification({ params: { id: 'private-id' }, user: { id: 'other-user' } }, {}))
            .rejects.toMatchObject({ statusCode: 404 });
        await expect(withdrawVerification({ params: { id: 'verification-pending' }, user: { id: 'user-1' } }, {}))
            .rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.verification.updateMany).not.toHaveBeenCalled();
    });

    it('stops when a review wins the race with withdrawal', async () => {
        prisma.verification.findFirst.mockResolvedValue({ id: 'verification-pending', userId: 'user-1', status: 'PENDING', documentType: 'PAN_FRONT' });
        prisma.verification.updateMany.mockResolvedValueOnce({ count: 0 });

        await expect(withdrawVerification({ params: { id: 'verification-pending' }, user: { id: 'user-1' } }, {}))
            .rejects.toMatchObject({ statusCode: 409 });
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });
});
