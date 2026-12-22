import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { verificationUploadLimiter } from './rateLimit.middleware.js';

describe('private verification upload limiter', () => {
    it('limits uploads per authenticated account', async () => {
        const app = express();
        const userId = `qa-${Date.now()}-${Math.random()}`;
        app.use((req, _res, next) => { req.user = { id: req.get('x-qa-user') || userId }; next(); });
        app.post('/', verificationUploadLimiter, (_req, res) => res.sendStatus(204));

        for (let count = 0; count < 12; count += 1) await request(app).post('/').expect(204);
        await request(app).post('/').expect(429).expect(({ body }) => {
            expect(body.message).toMatch(/verification uploads/i);
        });
        await request(app).post('/').set('x-qa-user', `${userId}-second`).expect(204);
    });
});
