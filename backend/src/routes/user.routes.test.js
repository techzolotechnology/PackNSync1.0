import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const handlers = vi.hoisted(() => Object.fromEntries([
    'getUserById', 'updateUser', 'deleteUser', 'getUserTrips', 'uploadAvatar', 'getMyReferral',
].map((name) => [name, vi.fn()])));

vi.mock('../controllers/user.controller.js', () => handlers);
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: '11aa2222-3333-4444-8555-666677778888', role: 'USER' }; next(); },
    optionalAuth: (_req, _res, next) => next(),
}));
vi.mock('../middleware/adminMfa.middleware.js', () => ({ requireAdminMfaForAdmin: (_req, _res, next) => next() }));
vi.mock('../middleware/vehicleUpload.middleware.js', () => ({
    sanitizeVehicleUpload: (_req, _res, next) => next(),
    vehicleImageUpload: { single: () => (_req, _res, next) => next() },
}));
vi.mock('./rentalBusiness.routes.js', async () => {
    const { Router } = await import('express');
    return { businessRouter: Router() };
});

const { userRouter } = await import('./user.routes.js');
const app = express();
app.use(express.json());
app.use('/api/users', userRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('user route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects SQL-shaped user IDs before profile or trip-history handlers', async () => {
        const id = encodeURIComponent("' OR 1=1 --");
        await request(app).get(`/api/users/${id}`).expect(404, { message: 'User not found.' });
        await request(app).get(`/api/users/${id}/trips`).expect(404, { message: 'User not found.' });

        expect(handlers.getUserById).not.toHaveBeenCalled();
        expect(handlers.getUserTrips).not.toHaveBeenCalled();
    });

    it('rejects malformed account mutation IDs before update or deletion handlers', async () => {
        await request(app).put('/api/users/not-a-uuid').send({ name: 'Tampered' }).expect(404, { message: 'User not found.' });
        await request(app).delete('/api/users/not-a-uuid').expect(404, { message: 'User not found.' });

        expect(handlers.updateUser).not.toHaveBeenCalled();
        expect(handlers.deleteUser).not.toHaveBeenCalled();
    });
});
