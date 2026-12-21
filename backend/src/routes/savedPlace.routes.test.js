import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { db } = vi.hoisted(() => ({
    db: { userSavedPlace: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() } },
}));

vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => {
        const id = req.get('x-user-id');
        if (!id) return next(Object.assign(new Error('Not authenticated.'), { statusCode: 401 }));
        req.user = { id };
        next();
    },
}));

const { savedPlaceRouter } = await import('./savedPlace.routes.js');
const app = express();
app.use(express.json());
app.use('/api/saved-places', savedPlaceRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

beforeEach(() => {
    vi.clearAllMocks();
    db.userSavedPlace.findMany.mockResolvedValue([]);
    db.userSavedPlace.upsert.mockImplementation(async ({ create }) => ({ id: 'saved-1', ...create }));
    db.userSavedPlace.deleteMany.mockResolvedValue({ count: 0 });
});

describe('saved-place access control', () => {
    it('rejects unauthenticated reads before querying saved places', async () => {
        await request(app).get('/api/saved-places').expect(401);
        expect(db.userSavedPlace.findMany).not.toHaveBeenCalled();
    });

    it('ignores a tampered userId query and reads only the authenticated account', async () => {
        const response = await request(app)
            .get('/api/saved-places?userId=victim')
            .set('x-user-id', 'attacker')
            .expect(200);

        expect(response.headers['cache-control']).toBe('private, no-store');
        expect(db.userSavedPlace.findMany).toHaveBeenCalledWith({
            where: { userId: 'attacker' }, orderBy: { createdAt: 'desc' }, take: 500,
        });
    });

    it('stores SQL-shaped place IDs as bound literal values and ignores mass-assigned ownership', async () => {
        const placeId = "place' OR '1'='1";
        await request(app).post('/api/saved-places').set('x-user-id', 'attacker').send({
            placeId, name: 'Synthetic place', userId: 'victim', isAdmin: true,
        }).expect(201);

        expect(db.userSavedPlace.upsert).toHaveBeenCalledWith({
            where: { userId_placeId: { userId: 'attacker', placeId } },
            create: { userId: 'attacker', placeId, name: 'Synthetic place', address: null, lat: null, lng: null, rating: null, photoUrl: null, source: 'EXPLORE' },
            update: { placeId, name: 'Synthetic place', address: null, lat: null, lng: null, rating: null, photoUrl: null, source: 'EXPLORE' },
        });
    });

    it('cannot delete another user’s saved place by changing the URL ID', async () => {
        const id = '66666666-6666-4666-8666-666666666666';
        await request(app).delete(`/api/saved-places/${id}`).set('x-user-id', 'attacker').expect(200);

        expect(db.userSavedPlace.deleteMany).toHaveBeenCalledWith({ where: { id, userId: 'attacker' } });
    });

    it('rejects malformed saved-place IDs before the user-scoped delete query', async () => {
        await request(app).delete('/api/saved-places/not-a-uuid').set('x-user-id', 'attacker')
            .expect(404, { message: 'Saved place not found.' });

        expect(db.userSavedPlace.deleteMany).not.toHaveBeenCalled();
    });
});
