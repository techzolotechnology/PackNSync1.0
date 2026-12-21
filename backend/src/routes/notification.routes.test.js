import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { updateMany } = vi.hoisted(() => ({ updateMany: vi.fn() }));
vi.mock('../utils/prisma.js', () => ({ prisma: { notification: { findMany: vi.fn(), updateMany }, pushToken: { upsert: vi.fn(), deleteMany: vi.fn() } } }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'user-a', role: 'USER' }; next(); },
}));

const { notificationRouter } = await import('./notification.routes.js');
const app = express();
app.use('/api/notifications', notificationRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('notification route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed and SQL-shaped notification IDs before updateMany', async () => {
        for (const id of ['not-a-uuid', "' OR 1=1 --"]) {
            await request(app).put(`/api/notifications/${encodeURIComponent(id)}/read`)
                .expect(404, { message: 'Notification not found.' });
        }

        expect(updateMany).not.toHaveBeenCalled();
    });

    it('scopes a valid notification ID update to the authenticated user', async () => {
        const id = '77777777-7777-4777-8777-777777777777';
        await request(app).put(`/api/notifications/${id}/read`).expect(200);

        expect(updateMany).toHaveBeenCalledWith({
            where: { id, userId: 'user-a' }, data: { isRead: true },
        });
    });
});
