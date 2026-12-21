import { expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { authLimiter } from './rateLimit.middleware.js';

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
