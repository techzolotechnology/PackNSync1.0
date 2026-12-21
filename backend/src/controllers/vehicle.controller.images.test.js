import { beforeEach, describe, expect, it, vi } from 'vitest';

const { vehicle } = vi.hoisted(() => ({
    vehicle: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
}));

vi.mock('../utils/prisma.js', () => ({ prisma: { vehicle } }));
vi.mock('../utils/verificationHelpers.js', () => ({
    assertFullyVerified: vi.fn(), assertPolicyAccepted: vi.fn(), assertVehicleVerified: vi.fn(),
}));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: {}, isCloudinaryConfigured: () => false }));
vi.mock('../utils/publicUrl.js', () => ({ publicFileUrl: vi.fn() }));

import { registerVehicle, updateVehicle, validateVehiclePhotoUrls } from './vehicle.controller.js';

const host = { id: 'host-1', role: 'USER' };
const apiOrigin = 'https://api.pickandsync.test';
const photo = (id) => `${apiOrigin}/uploads/vehicles/${id}.jpg`;
const photos = [
    photo('11111111-1111-4111-8111-111111111111'),
    photo('22222222-2222-4222-8222-222222222222'),
    photo('33333333-3333-4333-8333-333333333333'),
];
const reqFor = (body) => ({
    user: host,
    body,
    protocol: 'https',
    get: (name) => name === 'host' ? 'api.pickandsync.test' : undefined,
});
const res = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });

describe('vehicle registration photo ownership boundary', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('API_PUBLIC_URL', apiOrigin);
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'pns-test-cloud');
        vehicle.findUnique.mockResolvedValue(null);
        vehicle.create.mockResolvedValue({ id: 'vehicle-1', images: photos });
        vehicle.update.mockResolvedValue({ id: 'vehicle-1', images: photos });
    });

    it('accepts three distinct API-uploaded vehicle photos', () => {
        expect(validateVehiclePhotoUrls(photos, reqFor({}))).toEqual(photos);
    });

    it('accepts only this project’s versioned Cloudinary vehicle-upload folder', () => {
        const cloudPhotos = photos.map((_, index) => `https://res.cloudinary.com/pns-test-cloud/image/upload/v123456/packandsync/vehicles/${index + 1}1111111-1111-4111-8111-111111111111.jpg`);
        expect(validateVehiclePhotoUrls(cloudPhotos, reqFor({}))).toEqual(cloudPhotos);
        expect(() => validateVehiclePhotoUrls(cloudPhotos.map((url) => url.replace('/vehicles/', '/other/')), reqFor({})))
            .toThrow('Upload each vehicle photo using PickAndSync.');
    });

    it.each([
        ['third-party URLs', ['https://attacker.example/a.jpg', 'https://attacker.example/b.jpg', 'https://attacker.example/c.jpg']],
        ['duplicate URLs', [photos[0], photos[0], photos[1]]],
        ['non-string values', [photos[0], {}, photos[2]]],
        ['more than ten URLs', [...photos, ...photos, ...photos, photos[0]]],
    ])('rejects %s', (_label, candidate) => {
        expect(() => validateVehiclePhotoUrls(candidate, reqFor({}))).toThrow();
    });

    it('rejects external photos before registration writes a vehicle', async () => {
        const request = reqFor({
            make: 'Test', model: 'Car', year: 2024, type: 'CAR', licensePlate: 'TEST-123',
            seats: 5, fuelType: 'Petrol', transmission: 'Manual',
            images: ['https://evil.example/1.jpg', 'https://evil.example/2.jpg', 'https://evil.example/3.jpg'],
        });
        await expect(registerVehicle(request, res())).rejects.toMatchObject({ statusCode: 400 });
        expect(vehicle.create).not.toHaveBeenCalled();
    });

    it('rejects external photo replacement before updating an existing vehicle', async () => {
        vehicle.findUnique.mockResolvedValue({ id: 'vehicle-1', ownerId: host.id, type: 'CAR', images: photos });
        await expect(updateVehicle({ ...reqFor({ images: ['https://evil.example/1.jpg', ...photos.slice(1)] }), params: { id: 'vehicle-1' } }, res()))
            .rejects.toMatchObject({ statusCode: 400 });
        expect(vehicle.update).not.toHaveBeenCalled();
    });

    it('preserves an unchanged legacy photo set during unrelated vehicle edits', async () => {
        const legacyImages = ['https://images.unsplash.com/photo-legacy-1', 'https://images.unsplash.com/photo-legacy-2', 'https://images.unsplash.com/photo-legacy-3'];
        vehicle.findUnique.mockResolvedValue({ id: 'vehicle-1', ownerId: host.id, type: 'CAR', images: legacyImages });
        await updateVehicle({ ...reqFor({ images: legacyImages, make: 'Updated make' }), params: { id: 'vehicle-1' } }, res());
        expect(vehicle.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'vehicle-1' }, data: { make: 'Updated make', images: legacyImages },
        }));
    });
});
