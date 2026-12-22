import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getUserVerificationState, flushVerificationAssetCleanup, queueVerificationAssetCleanup, sanitizeVerificationUpload, storeVerificationAsset, notifyUser } = vi.hoisted(() => ({
    getUserVerificationState: vi.fn(),
    flushVerificationAssetCleanup: vi.fn(),
    queueVerificationAssetCleanup: vi.fn(),
    sanitizeVerificationUpload: vi.fn(),
    storeVerificationAsset: vi.fn(),
    notifyUser: vi.fn(),
}));
const { prisma } = vi.hoisted(() => ({
    prisma: {
        policyAcceptance: { findFirst: vi.fn() },
        vehicle: { findFirst: vi.fn() },
        verification: { findFirst: vi.fn() },
    },
}));
vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/verificationHelpers.js', () => ({
    POLICY_VERSIONS: { KYC_DOCUMENTS: '2.0' },
    getUserVerificationState,
}));
vi.mock('../utils/notify.js', () => ({ notifyUser }));
vi.mock('../utils/verificationAssets.js', () => ({
    isLocalVerificationAsset: vi.fn(),
    storeVerificationAsset,
}));
vi.mock('../utils/verificationAssetCleanup.js', () => ({ flushVerificationAssetCleanup, queueVerificationAssetCleanup }));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({
    sanitizeVerificationUpload,
    removeVerificationUpload: vi.fn(),
}));

const { getVerificationStatus, submitVerificationDocuments } = await import('./verification.controller.js');

beforeEach(() => {
    vi.clearAllMocks();
    prisma.vehicle.findFirst.mockResolvedValue(null);
});

describe('GET verification status', () => {
    it('does not return document numbers, storage keys, provider IDs, or direct document URLs', async () => {
        const record = {
            id: 'verification-id', documentType: 'AADHAAR', status: 'PENDING', createdAt: new Date(),
            documentNumber: '123456789012', documentUrl: '/private/file.jpg',
            storageKey: 'pickandsync/verification/secret', digiLockerId: 'provider-secret',
        };
        getUserVerificationState.mockResolvedValue({
            verifications: [record], latestByType: { AADHAAR: record }, policies: [], policiesAccepted: {},
            isFullyVerified: false, isDriverVerified: false, hasPendingKyc: true,
            hasMissingKyc: true, hasMissingDriverLicense: true, hasRejectedKyc: false,
        });
        const response = { set: vi.fn().mockReturnThis(), json: vi.fn() };

        await getVerificationStatus({ user: { id: 'user-id' } }, response);

        expect(response.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
        const body = JSON.stringify(response.json.mock.calls[0][0]);
        expect(body).not.toMatch(/123456789012|private\/file|provider-secret|storageKey|digiLockerId/);
        expect(body).toContain('AADHAAR');
    });
});

describe('POST verification documents', () => {
    it('queues previously rejected private files inside the resubmission transaction', async () => {
        const oldAssets = [{ storageKey: 'pickandsync/verification/old-asset' }];
        const existing = { id: 'verification-id', status: 'REJECTED', assets: oldAssets };
        const tx = {
            verification: { update: vi.fn().mockResolvedValue({ ...existing, status: 'PENDING' }), create: vi.fn() },
            verificationAsset: { deleteMany: vi.fn(), createMany: vi.fn() },
        };
        prisma.policyAcceptance.findFirst.mockResolvedValue({ id: 'accepted-policy' });
        prisma.verification.findFirst.mockResolvedValue(existing);
        prisma.$transaction = vi.fn((work) => work(tx));
        sanitizeVerificationUpload.mockResolvedValue(undefined);
        storeVerificationAsset.mockResolvedValueOnce({ storageKey: 'pickandsync/verification/new-front', mimeType: 'image/jpeg', byteSize: 10 })
            .mockResolvedValueOnce({ storageKey: 'pickandsync/verification/new-back', mimeType: 'image/jpeg', byteSize: 10 });
        queueVerificationAssetCleanup.mockResolvedValue(1);
        flushVerificationAssetCleanup.mockResolvedValue({ checked: 1, deleted: 0, retrying: 1 });
        const req = {
            user: { id: 'authenticated-user' },
            body: { documentType: 'AADHAAR', consent: 'true' },
            files: {
                front: [{ path: 'missing-front', filename: 'front' }],
                back: [{ path: 'missing-back', filename: 'back' }],
            },
        };
        const response = { status: vi.fn().mockReturnThis(), json: vi.fn() };

        await submitVerificationDocuments(req, response);

        expect(queueVerificationAssetCleanup).toHaveBeenCalledWith(tx, oldAssets);
        expect(tx.verificationAsset.deleteMany).toHaveBeenCalledWith({ where: { verificationId: 'verification-id' } });
        expect(flushVerificationAssetCleanup).toHaveBeenCalledWith(['pickandsync/verification/old-asset']);
        expect(response.status).toHaveBeenCalledWith(201);
        expect(notifyUser).toHaveBeenCalledOnce();
    });

    it('keeps newly uploaded files in the cleanup queue when the verification transaction fails', async () => {
        prisma.policyAcceptance.findFirst.mockResolvedValue({ id: 'accepted-policy' });
        prisma.verification.findFirst.mockResolvedValue(null);
        prisma.$transaction = vi.fn().mockRejectedValue(new Error('synthetic database failure'));
        sanitizeVerificationUpload.mockResolvedValue(undefined);
        storeVerificationAsset.mockResolvedValueOnce({ storageKey: 'pickandsync/verification/new-front', mimeType: 'image/jpeg', byteSize: 10 })
            .mockResolvedValueOnce({ storageKey: 'pickandsync/verification/new-back', mimeType: 'image/jpeg', byteSize: 10 });
        queueVerificationAssetCleanup.mockResolvedValue(2);
        flushVerificationAssetCleanup.mockResolvedValue({ checked: 2, deleted: 0, retrying: 2 });
        const files = {
            front: [{ path: 'missing-front', filename: 'front' }],
            back: [{ path: 'missing-back', filename: 'back' }],
        };

        await expect(submitVerificationDocuments({
            user: { id: 'authenticated-user' },
            body: { documentType: 'PAN', consent: 'true' },
            files,
        }, {})).rejects.toThrow('synthetic database failure');

        expect(queueVerificationAssetCleanup).toHaveBeenCalledWith(prisma, [
            expect.objectContaining({ storageKey: 'pickandsync/verification/new-front' }),
            expect.objectContaining({ storageKey: 'pickandsync/verification/new-back' }),
        ]);
        expect(flushVerificationAssetCleanup).toHaveBeenCalledWith([
            'pickandsync/verification/new-front', 'pickandsync/verification/new-back',
        ]);
        expect(notifyUser).not.toHaveBeenCalled();
    });

    it('scopes a tampered RC vehicle id to the authenticated owner', async () => {
        prisma.policyAcceptance.findFirst.mockResolvedValue({ id: 'accepted-policy' });
        prisma.vehicle.findFirst.mockResolvedValue(null);
        const file = (filename) => ({ path: `missing-${filename}`, filename });
        const req = {
            user: { id: 'authenticated-user' },
            body: { documentType: 'RC', consent: 'true', vehicleId: '00000000-0000-4000-8000-000000000099' },
            files: { front: [file('front')], back: [file('back')], vehiclePhotos: [file('one'), file('two'), file('three')] },
        };

        await expect(submitVerificationDocuments(req, {})).rejects.toMatchObject({ statusCode: 404 });
        expect(prisma.vehicle.findFirst).toHaveBeenCalledWith({
            where: { id: '00000000-0000-4000-8000-000000000099', ownerId: 'authenticated-user' },
        });
        expect(prisma.verification.findFirst).not.toHaveBeenCalled();
    });

    it('rejects a malformed RC vehicle ID before querying the database', async () => {
        const req = {
            user: { id: 'authenticated-user' },
            body: { documentType: 'RC', consent: 'true', vehicleId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
            files: {
                front: [{ path: 'front', filename: 'front' }],
                back: [{ path: 'back', filename: 'back' }],
                vehiclePhotos: [{ path: 'one', filename: 'one' }, { path: 'two', filename: 'two' }, { path: 'three', filename: 'three' }],
            },
        };
        prisma.policyAcceptance.findFirst.mockResolvedValue({ id: 'accepted-policy' });

        await expect(submitVerificationDocuments(req, {})).rejects.toMatchObject({ statusCode: 400 });
        expect(prisma.vehicle.findFirst).not.toHaveBeenCalled();
        expect(prisma.verification.findFirst).not.toHaveBeenCalled();
    });
});
