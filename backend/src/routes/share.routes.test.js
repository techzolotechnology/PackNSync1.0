import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { shareRouter } from './share.routes.js';

const app = express();
app.use('/share', shareRouter);

describe('trip share link redirects', () => {
    it('opens the customer app on Android when requested and falls back to the website', async () => {
        const response = await request(app)
            .get('/share/trips/trip-42?openApp=1&invite=JOIN42')
            .set('User-Agent', 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')
            .expect(302);

        const location = response.headers.location;
        expect(location).toContain('intent://go.pickandsync.com/t/trip-42?invite=JOIN42');
        expect(location).toContain('package=com.packandsync.app');
        expect(location).toContain('S.browser_fallback_url=https%3A%2F%2Fpickandsync.com%2Ftrips%2Ftrip-42%3Finvite%3DJOIN42');
        expect(response.headers['cache-control']).toBe('no-store');
    });

    it('keeps website-originated and non-Android links on the website', async () => {
        const response = await request(app)
            .get('/share/trips/trip-42?invite=JOIN42')
            .set('User-Agent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1')
            .expect(302);

        expect(response.headers.location).toBe('https://pickandsync.com/trips/trip-42?invite=JOIN42');
        expect(response.headers['cache-control']).toBe('no-store');
    });
});
