import { describe, expect, it, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import 'express-async-errors';

const { handlers } = vi.hoisted(() => ({ handlers: Object.fromEntries([
    'getTrips', 'getMyOrganizedTrips', 'getCoverSuggestions', 'getTripById', 'getTripCarSuggestions',
    'createTrip', 'updateTrip', 'deleteTrip', 'requestToJoin', 'updateMemberStatus', 'leaveTrip',
    'createTripInvite', 'createAnnouncement', 'deleteAnnouncement', 'getTripMessages', 'getChatUnread',
    'markTripChatRead', 'getTripBudgetReadiness', 'saveTripBudgetReadiness',
].map((name) => [name, vi.fn()])) }));

vi.mock('../controllers/trip.controller.js', () => handlers);
vi.mock('../controllers/tripReadiness.controller.js', () => handlers);
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (_req, _res, next) => next(),
    optionalAuth: (_req, _res, next) => next(),
}));

const { tripRouter } = await import('./trip.routes.js');
const app = express();
app.use('/api/trips', tripRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('trip route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('blocks SQL-shaped and modified trip IDs before calling handlers', async () => {
        for (const id of ["' OR 1=1 --", '1 OR 1=1', '../00000000-0000-0000-0000-000000000000', 'bad-id']) {
            const response = await request(app).get(`/api/trips/${encodeURIComponent(id)}`);
            expect(response.status).toBe(404);
            expect(response.body.message).toBe('Trip not found.');
        }
        expect(handlers.getTripById).not.toHaveBeenCalled();
    });

    it('blocks malformed IDs on both budget-readiness routes before handler access', async () => {
        const malformedId = encodeURIComponent("' OR 1=1 --");
        const read = await request(app).get(`/api/trips/${malformedId}/budget-readiness`);
        const write = await request(app).put(`/api/trips/${malformedId}/budget-readiness`).send({ budgetCeiling: 15000 });

        expect(read.status).toBe(404);
        expect(write.status).toBe(404);
        expect(handlers.getTripBudgetReadiness).not.toHaveBeenCalled();
        expect(handlers.saveTripBudgetReadiness).not.toHaveBeenCalled();
    });

    it('allows a canonical UUID to reach the expected route handler', async () => {
        handlers.getTripById.mockImplementation((_req, res) => res.json({ ok: true }));
        await request(app).get('/api/trips/11aa2222-3333-4444-8555-666677778888').expect(200, { ok: true });
        expect(handlers.getTripById).toHaveBeenCalledOnce();
    });
});
