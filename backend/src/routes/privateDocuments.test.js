import 'express-async-errors';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const { prisma, cloudinary } = vi.hoisted(() => ({
    prisma: {
        user: { findUnique: vi.fn() },
        verification: { findUnique: vi.fn(), findFirst: vi.fn() },
        adminAuditLog: { create: vi.fn() },
    },
    cloudinary: { utils: { private_download_url: vi.fn() } },
}));
vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary, isCloudinaryConfigured: () => true }));

import { adminRouter } from './admin.routes.js';

const app = express();
app.use('/api/admin', adminRouter);
app.use((err, req, res, next) => res.status(err.statusCode || 500).send(err.message));
const path = '/api/admin/verification-documents/demo';
function read(mfaAt = Date.now(), url = path) {
    const token = jwt.sign({ sub: 'reviewer', mfaAt }, process.env.JWT_SECRET);
    return request(app).get(url).auth(token, { type: 'bearer' });
}

beforeEach(() => {
    vi.stubEnv('JWT_SECRET', 'local-test-only');
    vi.stubEnv('ADMIN_MFA_REQUIRED', 'false');
    vi.stubEnv('ADMIN_MFA_SESSION_HOURS', '1');
    prisma.user.findUnique.mockResolvedValue({ id: 'reviewer', role: 'ADMIN', totpEnabled: true });
    prisma.verification.findUnique.mockResolvedValue({ id: 'demo', createdAt: new Date(), status: 'PENDING', digiLockerId: 'cloudinary://fixture' });
    cloudinary.utils.private_download_url.mockReturnValue('https://example.invalid/private-test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('test-image')));
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetAllMocks();
});

it('requires authentication and an administrator role', async () => {
    await request(app).get(path).expect(401);
    prisma.user.findUnique.mockResolvedValueOnce({ role: 'USER' });
    await read().expect(403);
    expect(prisma.verification.findUnique).not.toHaveBeenCalled();
});

it('keeps modified document IDs out of private storage access', async () => {
    prisma.verification.findUnique.mockImplementation(({ where }) => where.id === 'demo'
        ? { id: 'demo', createdAt: new Date(), status: 'PENDING', digiLockerId: 'cloudinary://fixture' }
        : null);
    await read(Date.now(), '/api/admin/verification-documents/..%2F..%2Fuploads%2Frc%2Fanything.jpg').expect(404);
    expect(prisma.verification.findUnique).toHaveBeenCalledWith({ where: { id: '../../uploads/rc/anything.jpg' } });
    expect(cloudinary.utils.private_download_url).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
});

it.each([path, '/api/admin/rc-files/demo.jpg', '/api/admin/verification-files/demo.jpg'])(
    'requires recent MFA even with general MFA disabled for %s', async (url) => {
        await read(null, url).expect(403);
        await read(Date.now() - 3600001, url).expect(403);
        await read(Date.now() + 60000, url).expect(403);
        expect(fetch).not.toHaveBeenCalled();
    });

it('withholds expired documents', async () => {
    prisma.verification.findUnique.mockResolvedValueOnce({ status: 'EXPIRED', digiLockerId: 'cloudinary://fixture' });
    await read().expect(404);
    expect(fetch).not.toHaveBeenCalled();
});

it('withholds legacy local files without a current pending review record', async () => {
    const filename = '1234567890_0123456789abcdef0123456789abcdef.jpg';
    prisma.verification.findFirst.mockResolvedValue(null);
    await read(Date.now(), `/api/admin/verification-files/${filename}`).expect(404);
    expect(prisma.verification.findFirst).toHaveBeenCalledWith({ where: {
        documentUrl: `/api/admin/verification-files/${filename}`, status: 'PENDING', createdAt: { gt: expect.any(Date) },
    }, select: { id: true } });
    expect(prisma.adminAuditLog.create).not.toHaveBeenCalled();
});

it('withholds the image when the audit write fails', async () => {
    prisma.adminAuditLog.create.mockRejectedValueOnce(new Error('private-test'));
    const response = await read().expect(503);
    expect(response.text).not.toMatch(/test-image|private-test/);
});

it('keeps provider errors private', async () => {
    fetch.mockRejectedValueOnce(new Error('private-test'));
    const response = await read().expect(502);
    expect(response.text).not.toContain('private-test');
});

it('records authorized reads without logging the private file reference', async () => {
    const response = await read().expect(200).expect('Cache-Control', 'private, no-store').expect('Content-Type', 'image/jpeg');
    expect(response.body.toString()).toBe('test-image');
    expect(prisma.adminAuditLog.create).toHaveBeenCalledWith({ data: {
        adminId: 'reviewer', action: 'KYC_DOCUMENT_VIEW', targetType: 'VERIFICATION',
        targetId: 'demo', summary: 'Accessed a private verification document.',
    } });
});

it('enforces the retention cutoff before the next cleanup sweep', async () => {
    prisma.verification.findUnique.mockResolvedValue({
        status: 'PENDING', createdAt: new Date(Date.now() - 30 * 86400000), digiLockerId: 'cloudinary://fixture',
    });
    await read().expect(404);
    const token = jwt.sign({ sub: 'reviewer', mfaAt: Date.now() }, process.env.JWT_SECRET);
    await request(app).put('/api/admin/verifications/demo/approve').auth(token, { type: 'bearer' }).expect(409);
    expect(fetch).not.toHaveBeenCalled();
});

it.each(['verifications/demo/approve', 'verifications/demo/reject', 'vehicles/demo/verify', 'vehicles/demo/reject'])(
    'requires MFA for %s', async (route) => {
        const token = jwt.sign({ sub: 'reviewer' }, process.env.JWT_SECRET);
        await request(app).put('/api/admin/' + route).auth(token, { type: 'bearer' }).expect(403);
        expect(prisma.verification.findUnique).not.toHaveBeenCalled();
    });
