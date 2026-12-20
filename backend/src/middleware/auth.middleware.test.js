import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'express-async-errors';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const { user } = vi.hoisted(() => ({ user: { findUnique: vi.fn() } }));
vi.mock('../utils/prisma.js', () => ({ prisma: { user } }));

import { authenticate, authorize, optionalAuth } from './auth.middleware.js';

const SECRET = 'auth-middleware-test-secret';
const app = express();
app.get('/private', authenticate, (req, res) => res.json({ id: req.user.id, role: req.user.role }));
app.get('/optional', optionalAuth, (req, res) => res.json({ signedIn: Boolean(req.user) }));
app.get('/admin', authenticate, authorize('ADMIN'), (_req, res) => res.sendStatus(204));
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('authentication and role boundary', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.stubEnv('JWT_SECRET', SECRET);
    });

    it.each([
        ['missing', undefined],
        ['tampered', 'not.a.valid.token'],
        ['signed by another key', jwt.sign({ sub: 'user-1' }, 'attacker-key')],
        ['expired', jwt.sign({ sub: 'user-1' }, SECRET, { expiresIn: -1 })],
    ])('rejects a %s credential before loading an account', async (_label, token) => {
        const call = request(app).get('/private');
        const response = token ? await call.set('Authorization', `Bearer ${token}`) : await call;
        expect(response.status).toBe(401);
        expect(user.findUnique).not.toHaveBeenCalled();
    });

    it('loads an active account from the verified subject', async () => {
        user.findUnique.mockResolvedValue({ id: 'user-1', role: 'USER', isBanned: false });
        const token = jwt.sign({ sub: 'user-1' }, SECRET);
        await request(app).get('/private').set('Authorization', `Bearer ${token}`).expect(200, { id: 'user-1', role: 'USER' });
        expect(user.findUnique).toHaveBeenCalledWith({ where: { id: 'user-1' } });
    });

    it('blocks banned accounts and ordinary users from the admin route', async () => {
        user.findUnique.mockResolvedValueOnce({ id: 'user-1', role: 'USER', isBanned: true, banReason: null });
        const token = jwt.sign({ sub: 'user-1', role: 'ADMIN' }, SECRET);
        await request(app).get('/private').set('Authorization', `Bearer ${token}`).expect(403);

        user.findUnique.mockResolvedValueOnce({ id: 'user-1', role: 'USER', isBanned: false });
        await request(app).get('/admin').set('Authorization', `Bearer ${token}`).expect(403);
    });

    it('does not grant a session from an invalid optional credential', async () => {
        await request(app).get('/optional').set('Authorization', 'Bearer tampered').expect(200, { signedIn: false });
        expect(user.findUnique).not.toHaveBeenCalled();
    });

    it('does not relabel account database failures as invalid credentials or continue as a guest', async () => {
        user.findUnique.mockRejectedValue(new Error('database unavailable'));
        const token = jwt.sign({ sub: 'user-1' }, SECRET);
        await request(app).get('/private').set('Authorization', `Bearer ${token}`).expect(500);
        await request(app).get('/optional').set('Authorization', `Bearer ${token}`).expect(500);
    });
});
