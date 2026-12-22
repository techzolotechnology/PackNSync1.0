import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma, assertFullyVerified, assertPolicyAccepted } = vi.hoisted(() => ({
    prisma: { vehicle: { findUnique: vi.fn(), create: vi.fn() } },
    assertFullyVerified: vi.fn(),
    assertPolicyAccepted: vi.fn(),
}));

vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/verificationHelpers.js', () => ({ assertFullyVerified, assertPolicyAccepted }));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: { uploader: { upload: vi.fn() } }, isCloudinaryConfigured: vi.fn() }));
vi.mock('../utils/publicUrl.js', () => ({ publicFileUrl: vi.fn() }));

const { getVehicleById, registerVehicle } = await import('./vehicle.controller.js');

const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });

beforeEach(() => vi.clearAllMocks());

describe('vehicle privacy boundaries', () => {
    it('does not accept a client-supplied RC URL when registering a vehicle', async () => {
        prisma.vehicle.findUnique.mockResolvedValue(null);
        prisma.vehicle.create.mockResolvedValue({ id: 'vehicle-id' });

        await registerVehicle({
            user: { id: 'owner-id' },
            body: {
                make: 'Honda', model: 'City', year: 2025, type: 'CAR', licensePlate: 'HR00TEST', seats: 5,
                rcUrl: 'https://attacker.example/public-rc-image.jpg',
            },
        }, response());

        expect(prisma.vehicle.create).toHaveBeenCalledOnce();
        expect(prisma.vehicle.create.mock.calls[0][0].data).not.toHaveProperty('rcUrl');
    });

    it('returns only public vehicle fields from an ID lookup', async () => {
        prisma.vehicle.findUnique.mockResolvedValue({ id: 'vehicle-id', make: 'Honda', model: 'City', owner: { id: 'owner-id' } });
        const res = response();

        await getVehicleById({ params: { id: 'vehicle-id' } }, res);

        const query = prisma.vehicle.findUnique.mock.calls[0][0];
        expect(query).not.toHaveProperty('include');
        expect(query.select).toMatchObject({ id: true, make: true, model: true, owner: { select: { id: true, name: true, avatarUrl: true } } });
        expect(query.select).not.toHaveProperty('licensePlate');
        expect(query.select).not.toHaveProperty('rcUrl');
        expect(res.json).toHaveBeenCalledWith({ success: true, data: expect.objectContaining({ id: 'vehicle-id' }) });
    });
});
