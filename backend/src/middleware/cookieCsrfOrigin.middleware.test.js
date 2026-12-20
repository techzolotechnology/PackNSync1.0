import 'express-async-errors';
import { describe, expect, it } from 'vitest';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { cookieCsrfOrigin } from './cookieCsrfOrigin.middleware.js';

const app = express();
app.use(cookieParser());
app.use('/api', cookieCsrfOrigin(['https://pickandsync.com', 'https://www.pickandsync.com']));
app.post('/api/write', (_req, res) => res.sendStatus(204));
app.get('/api/read', (_req, res) => res.sendStatus(204));

describe('cookie-authenticated cross-origin writes', () => {
    it('blocks a hostile form origin when browser auth cookies are present', async () => {
        await request(app).post('/api/write').set('Cookie', 'access_token=synthetic').set('Origin', 'https://attacker.example').expect(403);
    });

    it('blocks opaque origins that cannot be trusted as the website', async () => {
        await request(app).post('/api/write').set('Cookie', 'refresh_token=synthetic').set('Origin', 'null').expect(403);
    });

    it('allows the configured website origin to use its auth cookie', async () => {
        await request(app).post('/api/write').set('Cookie', 'access_token=synthetic').set('Origin', 'https://pickandsync.com').expect(204);
    });

    it('does not block bearer-authenticated native clients', async () => {
        await request(app).post('/api/write').set('Authorization', 'Bearer synthetic').set('Origin', 'null').expect(204);
    });

    it('does not apply to safe reads', async () => {
        await request(app).get('/api/read').set('Cookie', 'access_token=synthetic').set('Origin', 'https://attacker.example').expect(204);
    });
});
