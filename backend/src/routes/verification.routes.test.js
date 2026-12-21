import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const handlers = vi.hoisted(() => ({
    submitVerification: vi.fn(), getVerificationStatus: vi.fn(), acceptPolicy: vi.fn(),
    getPolicyStatus: vi.fn(), uploadRcForOcr: vi.fn(), withdrawVerification: vi.fn(),
}));

vi.mock('../controllers/verification.controller.js', () => handlers);
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'user-a', role: 'USER' }; next(); },
}));
vi.mock('../middleware/rcUpload.middleware.js', () => ({ rcUpload: { single: () => (_req, _res, next) => next() } }));
vi.mock('../middleware/verificationUpload.middleware.js', () => ({ verificationUpload: { single: () => (_req, _res, next) => next() } }));

const { verificationRouter } = await import('./verification.routes.js');
const app = express();
app.use('/api/verifications', verificationRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('verification route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed and SQL-shaped withdrawal IDs before controller access', async () => {
        for (const id of ['not-a-uuid', "' OR 1=1 --", '../00000000-0000-0000-0000-000000000000']) {
            await request(app).post(`/api/verifications/${encodeURIComponent(id)}/withdraw`)
                .expect(404, { message: 'Verification not found.' });
        }

        expect(handlers.withdrawVerification).not.toHaveBeenCalled();
    });

    it('allows a well-formed verification ID through to owner-scoped withdrawal logic', async () => {
        handlers.withdrawVerification.mockImplementation((_req, res) => res.json({ success: true }));
        const id = '33333333-3333-4333-8333-333333333333';

        await request(app).post(`/api/verifications/${id}/withdraw`).expect(200, { success: true });

        expect(handlers.withdrawVerification).toHaveBeenCalledOnce();
        expect(handlers.withdrawVerification.mock.calls[0][0].params.id).toBe(id);
    });
});
