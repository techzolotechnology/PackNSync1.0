import 'express-async-errors';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'pns-report-evidence-test-'));
const evidenceName = 'owner_1234567890_ab12cd34.jpg';
const evidenceBytes = Buffer.from('synthetic test evidence');
await writeFile(path.join(uploadDir, evidenceName), evidenceBytes);

vi.doMock('../utils/prisma.js', () => ({ prisma: {} }));
vi.doMock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => {
        const id = req.get('x-user-id');
        if (!id) return next(Object.assign(new Error('Not authenticated.'), { statusCode: 401 }));
        req.user = { id, role: req.get('x-role') || 'USER', totpEnabled: req.get('x-totp-enabled') === 'true' };
        req.auth = { mfaAt: Number(req.get('x-mfa-at')) || 0 };
        next();
    },
}));
vi.doMock('../middleware/reportUpload.middleware.js', () => ({
    REPORT_UPLOAD_DIR: uploadDir,
    reportEvidenceUpload: { single: () => (_req, _res, next) => next() },
    sanitizeReportEvidence: (_req, _res, next) => next(),
}));
vi.doMock('../middleware/adminMfa.middleware.js', () => ({
    adminMfaRequired: () => true,
    adminMfaSessionMs: () => 12 * 60 * 60 * 1000,
}));
vi.doMock('../utils/hostEarnings.js', () => ({ holdEarningForBooking: vi.fn() }));
vi.doMock('../utils/adminAlerts.js', () => ({ sendAdminAlert: vi.fn() }));

const { reportRouter } = await import('./report.routes.js');
const app = express();
app.use('/api/reports', reportRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

afterAll(async () => rm(uploadDir, { recursive: true, force: true }));
beforeEach(() => vi.clearAllMocks());

describe('private report evidence access control', () => {
    it('requires authentication before serving an evidence file', async () => {
        await request(app).get(`/api/reports/evidence/${evidenceName}`).expect(401);
    });

    it('serves the synthetic image only to its uploader and disables caching', async () => {
        const response = await request(app)
            .get(`/api/reports/evidence/${evidenceName}`)
            .set('x-user-id', 'owner')
            .expect(200);

        expect(response.headers['cache-control']).toBe('private, no-store');
        expect(response.body).toEqual(evidenceBytes);
    });

    it('hides another user’s evidence when the URL filename is changed', async () => {
        const response = await request(app)
            .get(`/api/reports/evidence/${evidenceName}`)
            .set('x-user-id', 'attacker')
            .expect(404);

        expect(response.body).not.toEqual(evidenceBytes);
    });

    it('allows an admin only with a fresh MFA timestamp', async () => {
        const fresh = await request(app)
            .get(`/api/reports/evidence/${evidenceName}`)
            .set({ 'x-user-id': 'reviewer', 'x-role': 'ADMIN', 'x-totp-enabled': 'true', 'x-mfa-at': String(Date.now()) })
            .expect(200);
        expect(fresh.body).toEqual(evidenceBytes);

        await request(app)
            .get(`/api/reports/evidence/${evidenceName}`)
            .set({ 'x-user-id': 'reviewer', 'x-role': 'ADMIN', 'x-totp-enabled': 'true', 'x-mfa-at': String(Date.now() - 13 * 60 * 60 * 1000) })
            .expect(404);
    });

    it('rejects path traversal instead of serving a sibling file', async () => {
        await request(app)
            .get('/api/reports/evidence/%2e%2e%2fsecret.jpg')
            .set('x-user-id', 'attacker')
            .expect(404);
    });
});
