import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db } = vi.hoisted(() => ({
    db: {
        rentalListing: { findMany: vi.fn(), findUnique: vi.fn() },
        driverReview: { findMany: vi.fn() },
    },
}));
vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../utils/rentalBusiness.js', () => ({ assertBusinessApproved: vi.fn(), publicBusinessSelect: { businessName: true } }));
vi.mock('../controllers/driverReview.controller.js', () => ({ averageRating: vi.fn(() => 0) }));
vi.mock('../controllers/hostListing.controller.js', () => ({ listingChanges: vi.fn() }));
vi.mock('../utils/verificationHelpers.js', () => ({
    assertFullyVerified: vi.fn(), assertDriverVerified: vi.fn(), assertPolicyAccepted: vi.fn(), assertVehicleVerified: vi.fn(),
}));

import { getListingById, getListings } from './rental.controller.js';

const privateVehicleFields = ['id', 'ownerId', 'licensePlate', 'rcUrl', 'isVerified', 'createdAt', 'updatedAt'];
const response = () => ({ json: vi.fn() });

describe('public rental vehicle fields', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        db.rentalListing.findMany.mockResolvedValue([]);
    });

    it('selects only vehicle display fields for public listing search', async () => {
        await getListings({ query: {} }, response());
        const query = db.rentalListing.findMany.mock.calls[0][0];
        const select = query.include.vehicle.select;
        for (const field of privateVehicleFields) expect(select).not.toHaveProperty(field);
        expect(select).toMatchObject({ make: true, model: true, type: true, images: true });
        expect(query.where.host).toEqual({ is: { isBanned: false } });
    });

    it('selects only vehicle display fields for public listing detail', async () => {
        db.rentalListing.findUnique.mockResolvedValue({
            isActive: true,
            vehicle: { make: 'Test', model: 'Car', type: 'CAR' },
            host: { businessProfile: null },
        });
        const res = response();
        await getListingById({ params: { id: 'listing-1' } }, res);
        const query = db.rentalListing.findUnique.mock.calls[0][0];
        const select = query.include.vehicle.select;
        for (const field of privateVehicleFields) expect(select).not.toHaveProperty(field);
        expect(query.where).toMatchObject({ isActive: true, host: { is: { isBanned: false } } });
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it('hides paused listings and unapproved rental shops from the public detail route', async () => {
        db.rentalListing.findUnique.mockResolvedValueOnce(null);
        await expect(getListingById({ params: { id: 'paused-listing' } }, response()))
            .rejects.toMatchObject({ statusCode: 404 });
        db.rentalListing.findUnique.mockResolvedValueOnce({
            isActive: true,
            vehicle: { type: 'CAR' },
            host: { businessProfile: { hostType: 'RENTAL_SHOP', status: 'PENDING' } },
        });
        await expect(getListingById({ params: { id: 'unapproved-shop-listing' } }, response()))
            .rejects.toMatchObject({ statusCode: 404 });
    });
});
