import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma } = vi.hoisted(() => ({
    prisma: {
        rentalListing: { findMany: vi.fn(), findUnique: vi.fn() },
        driverReview: { findMany: vi.fn() },
    },
}));

vi.mock('../utils/prisma.js', () => ({ prisma }));

const { getListingById, getListings } = await import('./rental.controller.js');
const response = () => ({ json: vi.fn() });

beforeEach(() => vi.clearAllMocks());

describe('public rental vehicle fields', () => {
    it('selects only public vehicle fields for rental search results', async () => {
        prisma.rentalListing.findMany.mockResolvedValue([]);

        await getListings({ query: {} }, response());

        expect(prisma.rentalListing.findMany.mock.calls[0][0].include.vehicle.select).toEqual({
            id: true, make: true, model: true, year: true, type: true, seats: true,
            fuelType: true, transmission: true, images: true, isVerified: true,
        });
    });

    it('does not select registration or RC URL for a public listing detail', async () => {
        prisma.rentalListing.findUnique.mockResolvedValue({
            id: 'listing-id',
            vehicle: { id: 'vehicle-id', make: 'Honda', model: 'City', type: 'CAR' },
            host: { id: 'owner-id', name: 'Host' },
        });

        await getListingById({ params: { id: 'listing-id' } }, response());

        const select = prisma.rentalListing.findUnique.mock.calls[0][0].include.vehicle.select;
        expect(select).not.toHaveProperty('licensePlate');
        expect(select).not.toHaveProperty('rcUrl');
    });
});
