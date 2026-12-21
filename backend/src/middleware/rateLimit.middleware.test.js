import { expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { authLimiter, paidApiLimiter, tripMediaImportLimiter } from './rateLimit.middleware.js';

it('caps OTP endpoint attempts per client IP and returns a retry response', async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.post('/otp', authLimiter, (_req, res) => res.sendStatus(204));
    const clientIp = '198.51.100.231';
    for (let attempt = 0; attempt < 20; attempt += 1) {
        await request(app).post('/otp').set('X-Forwarded-For', clientIp).expect(204);
    }
    const limited = await request(app).post('/otp').set('X-Forwarded-For', clientIp).expect(429);
    expect(limited.body.message).toMatch(/Too many sign-in attempts/);
    expect(limited.headers['ratelimit-limit']).toBe('20');
});

it('keeps IPv6 requests in the same subnet bucket for paid APIs', async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.get('/paid', paidApiLimiter, (_req, res) => res.sendStatus(204));
    const prefix = '2001:db8:abcd:1234';
    for (let attempt = 0; attempt < 40; attempt += 1) {
        const address = `${prefix}:${attempt.toString(16)}::1`;
        await request(app).get('/paid').set('X-Forwarded-For', address).expect(204);
    }
    await request(app).get('/paid').set('X-Forwarded-For', `${prefix}:ffff::1`).expect(429);
});

it('keeps IPv6 requests in the same subnet bucket for trip media imports', async () => {
    const app = express();
    app.set('trust proxy', 1);
    app.post('/trip-media', tripMediaImportLimiter, (_req, res) => res.sendStatus(204));
    const prefix = '2001:db8:abcd:5678';
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const address = `${prefix}:${attempt.toString(16)}::1`;
        await request(app).post('/trip-media').set('X-Forwarded-For', address).expect(204);
    }
    await request(app).post('/trip-media').set('X-Forwarded-For', `${prefix}:ffff::1`).expect(429);
});
