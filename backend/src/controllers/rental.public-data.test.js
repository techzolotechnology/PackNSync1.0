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
        const select = db.rentalListing.findMany.mock.calls[0][0].include.vehicle.select;
        for (const field of privateVehicleFields) expect(select).not.toHaveProperty(field);
        expect(select).toMatchObject({ make: true, model: true, type: true, images: true });
    });

    it('selects only vehicle display fields for public listing detail', async () => {
        db.rentalListing.findUnique.mockResolvedValue({ vehicle: { make: 'Test', model: 'Car', type: 'CAR' } });
        const res = response();
        await getListingById({ params: { id: 'listing-1' } }, res);
        const select = db.rentalListing.findUnique.mock.calls[0][0].include.vehicle.select;
        for (const field of privateVehicleFields) expect(select).not.toHaveProperty(field);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });
});
