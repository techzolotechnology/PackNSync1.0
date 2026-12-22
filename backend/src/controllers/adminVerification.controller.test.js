import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma } = vi.hoisted(() => ({
    prisma: {
        vehicle: { findUnique: vi.fn() },
        $queryRaw: vi.fn(),
        verification: { findFirst: vi.fn(), findUnique: vi.fn() },
        verificationAsset: { findMany: vi.fn() },
        $transaction: vi.fn(),
    },
}));

vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/notify.js', () => ({ notifyUser: vi.fn() }));
vi.mock('../utils/audit.js', () => ({ logAdminAction: vi.fn() }));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({ removeVerificationUpload: vi.fn() }));
vi.mock('../utils/verificationAssets.js', () => ({ deleteVerificationAsset: vi.fn() }));

const { approveVerification, rejectVehicle } = await import('./adminVerification.controller.js');

describe('admin vehicle rejection', () => {
    beforeEach(() => vi.clearAllMocks());

    it('refuses to bypass the matching pending RC document review', async () => {
        prisma.vehicle.findUnique.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000002', ownerId: 'owner-id', type: 'CAR', licensePlate: 'HR01AB1234', isVerified: false });
        prisma.verification.findFirst.mockResolvedValue(null);

        await expect(rejectVehicle({ params: { id: '00000000-0000-4000-8000-000000000002' }, body: {} }, {}))
            .rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.verification.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ userId: 'owner-id', documentType: 'RC', documentNumber: 'HR01AB1234', status: 'PENDING' }),
        }));
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('refuses approval when a submitted document is missing front or back images', async () => {
        prisma.verification.findUnique.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000003', status: 'PENDING', documentType: 'AADHAAR' });
        prisma.verificationAsset.findMany.mockResolvedValue([{ side: 'FRONT' }]);

        await expect(approveVerification({ params: { id: '00000000-0000-4000-8000-000000000003' }, body: {} }, {}))
            .rejects.toMatchObject({ statusCode: 409 });
    });

    it('refuses RC approval without the required vehicle photos', async () => {
        prisma.verification.findUnique.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000004', status: 'PENDING', documentType: 'RC' });
        prisma.verificationAsset.findMany.mockResolvedValue([{ side: 'FRONT' }, { side: 'BACK' }, { side: 'VEHICLE_1' }]);

        await expect(approveVerification({ params: { id: '00000000-0000-4000-8000-000000000004' }, body: {} }, {}))
            .rejects.toMatchObject({ statusCode: 409 });
    });

    it('allows emergency revocation only for an already verified vehicle', async () => {
        prisma.vehicle.findUnique.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000005', ownerId: 'owner-id', type: 'CAR', isVerified: true, make: 'Test', model: 'Car', licensePlate: 'HR01AB1234' });
        const transaction = {
            $queryRaw: vi.fn(),
            vehicle: { update: vi.fn() },
            rentalListing: { updateMany: vi.fn() },
            verification: { updateMany: vi.fn() },
        };
        prisma.$transaction.mockImplementation(async (callback) => callback(transaction));
        const response = { json: vi.fn() };

        await rejectVehicle({ params: { id: '00000000-0000-4000-8000-000000000005' }, body: { reason: 'Safety report' } }, response);

        expect(prisma.$transaction).toHaveBeenCalledOnce();
        expect(transaction.verification.updateMany).toHaveBeenCalledWith(expect.objectContaining({
            where: expect.objectContaining({ userId: 'owner-id', documentType: 'RC', status: 'VERIFIED' }),
            data: expect.objectContaining({ status: 'REJECTED', verifiedAt: null }),
        }));
        expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it('rejects malformed verification and vehicle IDs before database lookups', async () => {
        const req = { params: { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }, body: {} };
        await expect(approveVerification(req, {})).rejects.toMatchObject({ statusCode: 404 });
        await expect(rejectVehicle(req, {})).rejects.toMatchObject({ statusCode: 404 });
        expect(prisma.verification.findUnique).not.toHaveBeenCalled();
        expect(prisma.vehicle.findUnique).not.toHaveBeenCalled();
    });
});
