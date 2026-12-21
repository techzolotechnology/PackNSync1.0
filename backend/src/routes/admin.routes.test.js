import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import express from 'express';
import request from 'supertest';
import { fileURLToPath } from 'node:url';

const { chatFindUnique, authState } = vi.hoisted(() => ({
    chatFindUnique: vi.fn(),
    authState: { authenticated: true, role: 'ADMIN', mfa: true },
}));
vi.mock('../utils/prisma.js', () => ({ prisma: { exploreAiChat: { findUnique: chatFindUnique } } }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => {
        if (!authState.authenticated) return next(Object.assign(new Error('Not authenticated.'), { statusCode: 401 }));
        req.user = { id: 'admin-a', role: authState.role, totpEnabled: true };
        next();
    },
    authorize: (...roles) => (req, _res, next) => roles.includes(req.user?.role)
        ? next()
        : next(Object.assign(new Error('You do not have permission to perform this action.'), { statusCode: 403 })),
}));
vi.mock('../middleware/adminMfa.middleware.js', () => ({
    requireAdminMfa: (_req, _res, next) => authState.mfa
        ? next()
        : next(Object.assign(new Error('Admin MFA required.'), { statusCode: 403 })),
    requireRecentAdminMfa: (_req, _res, next) => authState.mfa
        ? next()
        : next(Object.assign(new Error('Admin MFA required.'), { statusCode: 403 })),
    adminMfaRequired: () => true,
    adminMfaSessionMs: () => 300000,
    requireAdminMfaForAdmin: (_req, _res, next) => next(),
}));

const { adminRouter } = await import('./admin.routes.js');
const app = express();
app.use('/api/admin', adminRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

const routeInventory = execFileSync(process.execPath, [
    fileURLToPath(new URL('../../../security-tests/generate-api-route-inventory.mjs', import.meta.url)),
], { encoding: 'utf8' });
const adminRoutes = routeInventory.split('\n').flatMap((line) => {
    const match = line.match(/^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \|/);
    if (!match || !match[2].startsWith('/api/admin/')) return [];
    return [{ method: match[1].toLowerCase(), path: match[2].replace(/:[^/]+/g, '00000000-0000-4000-8000-000000000001') }];
});

describe('direct admin route identifier validation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.assign(authState, { authenticated: true, role: 'ADMIN', mfa: true });
    });

    it('rejects malformed and SQL-shaped admin record IDs before lookup', async () => {
        for (const id of ['not-a-uuid', "' OR 1=1 --"]) {
            await request(app).get(`/api/admin/ai-chats/${encodeURIComponent(id)}`)
                .expect(404, { message: 'Resource not found.' });
        }

        expect(chatFindUnique).not.toHaveBeenCalled();
    });

    it('applies child-router ID guards to admin operations, money, reports, content, offers, business, and aviation', async () => {
        const cases = [
            ['get', '/api/admin/users/not-a-uuid/detail', 'Resource not found.'],
            ['post', '/api/admin/earnings/not-a-uuid/release', 'Resource not found.'],
            ['get', '/api/admin/reports/not-a-uuid', 'Report not found.'],
            ['get', '/api/admin/trips/not-a-uuid/chat', 'Resource not found.'],
            ['post', '/api/admin/offers/not-a-uuid/end', 'Offer not found.'],
            ['patch', '/api/admin/businesses/not-a-uuid/review', 'Business profile not found.'],
            ['patch', '/api/admin/aviation/not-a-uuid/review', 'Aircraft not found.'],
        ];

        for (const [method, path, message] of cases) {
            await request(app)[method](path).expect(404, { message });
        }
    });

    it('plumbs authentication, admin-role, and MFA gates across direct and mounted admin routes', async () => {
        const cases = [
            ['get', '/api/admin/overview'],
            ['get', '/api/admin/earnings'],
            ['get', '/api/admin/inspections'],
            ['get', '/api/admin/verifications'],
            ['put', '/api/admin/pricing/premium-banner'],
        ];

        authState.authenticated = false;
        for (const [method, path] of cases) await request(app)[method](path).expect(401);

        authState.authenticated = true;
        authState.role = 'USER';
        for (const [method, path] of cases) await request(app)[method](path).expect(403);

        authState.role = 'ADMIN';
        authState.mfa = false;
        for (const [method, path] of cases) await request(app)[method](path).expect(403);

    });

    it('denies anonymous and ordinary-user requests across every source-inventoried admin route', async () => {
        expect(adminRoutes.length).toBeGreaterThan(70);
        authState.authenticated = false;
        for (const { method, path } of adminRoutes) await request(app)[method](path).expect(401);

        authState.authenticated = true;
        authState.role = 'USER';
        for (const { method, path } of adminRoutes) await request(app)[method](path).expect(403);

        authState.role = 'ADMIN';
        authState.mfa = false;
        const protectedRoutes = adminRoutes.filter(({ path }) => !path.startsWith('/api/admin/2fa/'));
        for (const { method, path } of protectedRoutes) await request(app)[method](path).expect(403);
    });
});
