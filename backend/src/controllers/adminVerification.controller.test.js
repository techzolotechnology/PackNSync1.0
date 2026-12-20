import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { approveVerification, rejectVerification, verifyVehicle, rejectVehicle, listVerifications } from './adminVerification.controller.js';

vi.mock('../utils/prisma.js', () => ({ prisma: {
    $transaction: vi.fn(), verification: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    adminAuditLog: { create: vi.fn() },
    vehicle: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() }, rentalListing: { updateMany: vi.fn() },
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
        prisma.verification.findFirst.mockResolvedValue({ id: 'doc-1', status: 'PENDING' });
        prisma.verification.updateMany.mockResolvedValue({ count: 1 });
        prisma.vehicle.findFirst.mockResolvedValue(vehicle);
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'ok' });
        isCloudinaryConfigured.mockReturnValue(true);
        prisma.verification.update.mockResolvedValue({ id: 'doc-1', documentType: 'RC', status: 'VERIFIED', verifiedAt: new Date() });
    });

    it('does not approve an RC until three vehicle photos exist', async () => {
        prisma.vehicle.findFirst.mockResolvedValue({ ...vehicle, images: ['front'] });
        await expect(approveVerification({ params: { id: 'doc-1' } }, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
        expect(prisma.verification.updateMany).not.toHaveBeenCalled();
    });

    it('records a decision and keeps the private reference for retry when deletion is unavailable', async () => {
        cloudinary.uploader.destroy.mockResolvedValue({ result: 'error' });
        await approveVerification({ params: { id: 'doc-1' } }, { json: vi.fn() });
        expect(prisma.verification.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc-1', status: 'PENDING' }, data: expect.objectContaining({ status: 'VERIFIED' }) }));
    });

    const req = { params: { id: 'vehicle-1' }, body: {} };
    const vehicle = { id: 'vehicle-1', type: 'CAR', ownerId: 'user-1', licensePlate: 'HR01AB1234', images: ['a', 'b', 'c'] };
    beforeEach(() => {
        prisma.vehicle.findUnique.mockResolvedValue(vehicle);
        prisma.vehicle.update.mockResolvedValue(vehicle);
    });

    it.each(['PENDING', 'REJECTED', 'EXPIRED'])('blocks vehicle approval when the newest RC is %s', async (status) => {
        prisma.verification.findFirst.mockResolvedValue({ id: 'new', status });
        await expect(verifyVehicle(req, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.verification.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate },
            orderBy: { createdAt: 'desc' },
        }));
        expect(prisma.verification.update).not.toHaveBeenCalled();
        expect(prisma.vehicle.update).not.toHaveBeenCalled();
    });

    it('refuses an outdated RC review before deleting any evidence', async () => {
        prisma.verification.findFirst.mockResolvedValueOnce({ id: 'replacement', status: 'PENDING' });
        await expect(approveVerification({ params: { id: 'doc-1' } }, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
        expect(prisma.vehicle.update).not.toHaveBeenCalled();
    });

    it('approves the current RC only for the matching owner and plate', async () => {
        await approveVerification({ params: { id: 'doc-1' } }, { json: vi.fn() });
        expect(cloudinary.uploader.destroy).toHaveBeenCalledOnce();
        expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({ data: {
            adminId: null, action: 'KYC_APPROVE', targetType: 'VERIFICATION', targetId: 'doc-1',
            summary: 'Approved RC', metadata: { userId: 'user-1' },
        } });
        expect(prisma.vehicle.update).toHaveBeenCalledWith({
            where: { id: vehicle.id, ownerId: vehicle.ownerId, licensePlate: vehicle.licensePlate },
            data: { isVerified: true, rcUrl: null },
        });
    });

    it('does not delete review evidence if the decision audit cannot be saved', async () => {
        prisma.adminAuditLog.create.mockRejectedValueOnce(new Error('audit unavailable'));
        await expect(approveVerification({ params: { id: 'doc-1' } }, { json: vi.fn() })).rejects.toThrow('audit unavailable');
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it.each(['approve', 'reject'])('returns a conflict when a concurrent action already finalized the request (%s)', async (action) => {
        prisma.verification.updateMany.mockResolvedValueOnce({ count: 0 });
        const handler = action === 'approve' ? approveVerification : rejectVerification;
        await expect(handler({ params: { id: 'doc-1' }, body: {} }, { json: vi.fn() })).rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
        expect(prisma.vehicle.update).not.toHaveBeenCalled();
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it('requires a registration number on an RC before approval', async () => {
        prisma.verification.findUnique.mockResolvedValueOnce({ documentType: 'RC', status: 'PENDING', documentNumber: null });
        await expect(approveVerification(req, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(cloudinary.uploader.destroy).not.toHaveBeenCalled();
    });

    it('keeps pending rejection in the private document review workflow', async () => {
        prisma.verification.findFirst.mockResolvedValue({ id: 'doc-1', status: 'PENDING' });
        await expect(rejectVehicle(req, {})).rejects.toMatchObject({ statusCode: 409 });
        expect(prisma.verification.update).not.toHaveBeenCalled();
        prisma.vehicle.findMany.mockResolvedValue([{ id: vehicle.id }]);
        await rejectVerification({ params: { id: 'doc-1' }, body: {} }, { json: vi.fn() });
        expect(cloudinary.uploader.destroy).toHaveBeenCalledOnce();
        expect(prisma.verification.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'doc-1', status: 'PENDING' }, data: expect.objectContaining({ status: 'REJECTED' }) }));
        expect(prisma.verification.updateMany).toHaveBeenCalledWith({ where: { id: 'doc-1', status: 'REJECTED' }, data: { documentUrl: null, digiLockerId: null } });
        expect(prisma.rentalListing.updateMany).toHaveBeenCalledWith({
            where: { vehicleId: { in: [vehicle.id] } }, data: { isActive: false },
        });
    });

    it('allows a verified RC to support approval and later revocation', async () => {
        prisma.verification.findFirst.mockResolvedValue({ id: 'approved', status: 'VERIFIED' });
        await verifyVehicle(req, { json: vi.fn() });
        expect(prisma.verification.update).not.toHaveBeenCalled();
        await rejectVehicle(req, { json: vi.fn() });
        expect(prisma.verification.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'approved', status: 'VERIFIED' },
        }));
        expect(prisma.rentalListing.updateMany).toHaveBeenCalledOnce();
    });
});

describe('admin verification queue pagination', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.verification.findMany.mockResolvedValue([]);
        prisma.verification.count.mockResolvedValue(0);
    });

    it('caps large queue pages and returns the effective limit', async () => {
        const res = { set: vi.fn().mockReturnThis(), json: vi.fn() };
        prisma.verification.count.mockResolvedValue(250);
        await listVerifications({ query: { page: '2', limit: '1000000', status: 'pending' } }, res);

        expect(prisma.verification.count).toHaveBeenCalledWith({ where: { status: 'PENDING' } });
        expect(prisma.verification.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 100, take: 100 }));
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ pagination: { page: 2, limit: 100, total: 250 } }));
        expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    });

    it('redacts personal document numbers and private storage references from the review queue', async () => {
        prisma.verification.findMany.mockResolvedValue([
            {
                id: 'aadhaar-1', userId: 'user-1', documentType: 'AADHAAR_FRONT', documentNumber: '1234-5678-9012',
                documentUrl: '/api/admin/verification-documents/aadhaar-1', digiLockerId: 'cloudinary://private/aadhaar',
                status: 'PENDING', createdAt: new Date(), user: { id: 'user-1', name: 'Traveler', email: 'qa@example.test', phoneNumber: null, role: 'USER' },
            },
            {
                id: 'rc-1', userId: 'user-1', documentType: 'RC', documentNumber: 'HR26AB1234',
                documentUrl: '/api/admin/verification-documents/rc-1', digiLockerId: 'cloudinary://private/rc',
                status: 'PENDING', createdAt: new Date(), user: { id: 'user-1', name: 'Host', email: 'qa@example.test', phoneNumber: null, role: 'USER' },
            },
        ]);
        prisma.verification.count.mockResolvedValue(2);
        const res = { set: vi.fn().mockReturnThis(), json: vi.fn() };

        await listVerifications({ query: {} }, res);

        const { data } = res.json.mock.calls[0][0];
        expect(data[0].documentNumber).toBeNull();
        expect(data[0].documentUrl).toBe('/api/admin/verification-documents/aadhaar-1');
        expect(data[0]).not.toHaveProperty('digiLockerId');
        expect(data[1].documentNumber).toBe('HR26AB1234');
        expect(data[1]).not.toHaveProperty('digiLockerId');
        expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    });

    it('does not issue a deep database offset for a page beyond the queue', async () => {
        const res = { set: vi.fn().mockReturnThis(), json: vi.fn() };
        prisma.verification.count.mockResolvedValue(21);
        await listVerifications({ query: { page: '9007199254740991', limit: '20' } }, res);

        expect(prisma.verification.findMany).not.toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            data: [], pagination: { page: 9007199254740991, limit: 20, total: 21 },
        }));
    });

    it.each([
        [{ page: '0' }, 'Page must be a positive integer.'],
        [{ limit: '-1' }, 'Limit must be a positive integer.'],
        [{ status: 'PENDING OR 1=1' }, 'Invalid verification status.'],
    ])('rejects unsafe queue query values %#', async (query, message) => {
        await expect(listVerifications({ query }, {})).rejects.toMatchObject({ message, statusCode: 400 });
        expect(prisma.verification.findMany).not.toHaveBeenCalled();
    });
});
