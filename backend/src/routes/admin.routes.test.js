import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { chatFindUnique } = vi.hoisted(() => ({ chatFindUnique: vi.fn() }));
vi.mock('../utils/prisma.js', () => ({ prisma: { exploreAiChat: { findUnique: chatFindUnique } } }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'admin-a', role: 'ADMIN', totpEnabled: true }; next(); },
    authorize: () => (_req, _res, next) => next(),
}));
vi.mock('../middleware/adminMfa.middleware.js', () => ({
    requireAdminMfa: (_req, _res, next) => next(),
    requireRecentAdminMfa: (_req, _res, next) => next(),
    adminMfaRequired: () => true,
    adminMfaSessionMs: () => 300000,
    requireAdminMfaForAdmin: (_req, _res, next) => next(),
}));

const { adminRouter } = await import('./admin.routes.js');
const app = express();
app.use('/api/admin', adminRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('direct admin route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed and SQL-shaped admin record IDs before lookup', async () => {
        for (const id of ['not-a-uuid', "' OR 1=1 --"]) {
            await request(app).get(`/api/admin/ai-chats/${encodeURIComponent(id)}`)
                .expect(404, { message: 'Resource not found.' });
        }

        expect(chatFindUnique).not.toHaveBeenCalled();
    });
});
