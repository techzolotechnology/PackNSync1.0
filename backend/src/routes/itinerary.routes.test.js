import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { db, board, access } = vi.hoisted(() => ({
    db: {
        trip: { findUnique: vi.fn() },
        itineraryItem: { findMany: vi.fn(), create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    },
    board: { listTripPlaceIdeas: vi.fn(), createTripPlaceIdea: vi.fn(), deleteTripPlaceIdea: vi.fn(), voteForTripPlaceIdea: vi.fn(), commentOnTripPlaceIdea: vi.fn() },
    access: { canViewTrip: vi.fn() },
}));

vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../utils/tripAccess.js', () => access);
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'owner' }; next(); },
    optionalAuth: (_req, _res, next) => next(),
}));
vi.mock('../middleware/rateLimit.middleware.js', () => ({
    paidApiLimiter: (_req, _res, next) => next(),
    tripMediaImportLimiter: (_req, _res, next) => next(),
}));
vi.mock('../controllers/tripPlaceBoard.controller.js', () => board);
vi.mock('../controllers/tripSavedMedia.controller.js', () => ({
    importTripSavedMedia: vi.fn(), listTripSavedMedia: vi.fn(),
    tripMediaUpload: { single: () => (_req, _res, next) => next() },
}));

const { itineraryRouter } = await import('./itinerary.routes.js');
const app = express();
app.use(express.json());
app.use('/api/trips', itineraryRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('itinerary route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects SQL-shaped and malformed trip IDs before querying Prisma', async () => {
        for (const id of ["' OR 1=1 --", 'bad-id', '../00000000-0000-0000-0000-000000000000']) {
            await request(app).get(`/api/trips/${encodeURIComponent(id)}/itinerary`).expect(404, { message: 'Trip not found.' });
        }
        expect(db.trip.findUnique).not.toHaveBeenCalled();
        expect(db.itineraryItem.findMany).not.toHaveBeenCalled();
    });

    it('rejects malformed itinerary item IDs before checking the trip or item', async () => {
        await request(app)
            .put('/api/trips/11aa2222-3333-4444-8555-666677778888/itinerary/not-a-uuid')
            .send({ title: 'Changed by attacker' })
            .expect(404, { message: 'Itinerary item not found.' });

        expect(db.trip.findUnique).not.toHaveBeenCalled();
        expect(db.itineraryItem.findUnique).not.toHaveBeenCalled();
        expect(db.itineraryItem.update).not.toHaveBeenCalled();
    });

    it('rejects malformed place-idea IDs before calling the voting controller', async () => {
        await request(app)
            .put('/api/trips/11aa2222-3333-4444-8555-666677778888/place-ideas/not-a-uuid/vote')
            .send({ choice: 'yes' })
            .expect(404, { message: 'Place idea not found.' });

        expect(board.voteForTripPlaceIdea).not.toHaveBeenCalled();
        expect(db.trip.findUnique).not.toHaveBeenCalled();
    });

    it('does not query itinerary items for a private trip the viewer cannot access', async () => {
        db.trip.findUnique.mockResolvedValue({ id: '11aa2222-3333-4444-8555-666677778888', members: [], isPublic: false });
        access.canViewTrip.mockReturnValue(false);

        await request(app).get('/api/trips/11aa2222-3333-4444-8555-666677778888/itinerary').expect(404);

        expect(db.itineraryItem.findMany).not.toHaveBeenCalled();
    });

    it('marks itinerary responses private and non-cacheable', async () => {
        db.trip.findUnique.mockResolvedValue({ id: '11aa2222-3333-4444-8555-666677778888', members: [], isPublic: false });
        db.itineraryItem.findMany.mockResolvedValue([]);
        access.canViewTrip.mockReturnValue(true);

        const response = await request(app).get('/api/trips/11aa2222-3333-4444-8555-666677778888/itinerary').expect(200);

        expect(response.headers['cache-control']).toBe('private, no-store');
    });
});
