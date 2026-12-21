import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({ db: { vehicle: { findUnique: vi.fn() } } }));
vi.mock('../utils/prisma.js', () => ({ prisma: { vehicle: db.vehicle } }));
vi.mock('../utils/verificationHelpers.js', () => ({
    assertFullyVerified: vi.fn(), assertPolicyAccepted: vi.fn(), assertVehicleVerified: vi.fn(),
}));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: {}, isCloudinaryConfigured: () => false }));
vi.mock('../utils/publicUrl.js', () => ({ publicFileUrl: vi.fn() }));

import { getVehicleById } from './vehicle.controller.js';

const vehicle = { id: 'vehicle-1', ownerId: 'host-1', licensePlate: 'TEST123', rcUrl: '/private/rc', owner: { id: 'host-1' } };
const response = () => ({ json: vi.fn() });

describe('private vehicle details', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        db.vehicle.findUnique.mockResolvedValue(vehicle);
    });

    it('allows the owner to read their vehicle details', async () => {
        const res = response();
        await getVehicleById({ params: { id: vehicle.id }, user: { id: 'host-1', role: 'USER' } }, res);
        expect(res.json).toHaveBeenCalledWith({ success: true, data: vehicle });
    });

    it('hides another host’s vehicle from a signed-in outsider', async () => {
        await expect(getVehicleById({ params: { id: vehicle.id }, user: { id: 'guest-1', role: 'USER' } }, response()))
            .rejects.toMatchObject({ statusCode: 404, message: 'Vehicle not found.' });
    });

    it('allows an administrator to review the vehicle', async () => {
        const res = response();
        await getVehicleById({ params: { id: vehicle.id }, user: { id: 'admin-1', role: 'ADMIN' } }, res);
        expect(res.json).toHaveBeenCalledWith({ success: true, data: vehicle });
    });

    it('returns the same not-found result for an unknown vehicle', async () => {
        db.vehicle.findUnique.mockResolvedValue(null);
        await expect(getVehicleById({ params: { id: 'unknown' }, user: { id: 'guest-1', role: 'USER' } }, response()))
            .rejects.toMatchObject({ statusCode: 404, message: 'Vehicle not found.' });
    });
});
