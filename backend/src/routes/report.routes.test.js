import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { findUnique } = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock('../utils/prisma.js', () => ({ prisma: { report: { findUnique } } }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: req.get('x-user-id') || 'user-a', role: 'USER' }; next(); },
}));
vi.mock('../middleware/adminMfa.middleware.js', () => ({ adminMfaRequired: () => true, adminMfaSessionMs: () => 300000 }));
vi.mock('../middleware/reportUpload.middleware.js', () => ({
    REPORT_UPLOAD_DIR: 'unused', reportEvidenceUpload: { single: () => (_req, _res, next) => next() },
    sanitizeReportEvidence: (_req, _res, next) => next(),
}));
vi.mock('../utils/hostEarnings.js', () => ({ holdEarningForBooking: vi.fn() }));
vi.mock('../utils/adminAlerts.js', () => ({ sendAdminAlert: vi.fn() }));

const { reportRouter } = await import('./report.routes.js');
const app = express();
app.use('/api/reports', reportRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('customer report identifier and ownership checks', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed and SQL-shaped report IDs before lookup', async () => {
        for (const id of ['not-a-uuid', "' OR 1=1 --"]) {
            await request(app).get(`/api/reports/${encodeURIComponent(id)}`).expect(404, { message: 'Report not found.' });
        }

        expect(findUnique).not.toHaveBeenCalled();
    });

    it('hides a valid other-user report with a generic 404', async () => {
        const id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
        findUnique.mockResolvedValue({
            id, reporterId: 'user-b', status: 'OPEN', messages: [],
            booking: null,
        });

        await request(app).get(`/api/reports/${id}`).set('x-user-id', 'user-a')
            .expect(404, { message: 'Report not found.' });

        expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id } }));
    });
});
