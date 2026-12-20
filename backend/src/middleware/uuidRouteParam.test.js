import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { uuidRouteParam } from './uuidRouteParam.js';

describe('UUID route parameter guard', () => {
    it('rejects SQL, path and malformed IDs before the route handler runs', async () => {
        const app = express();
        let handlerCalls = 0;
        app.param('id', uuidRouteParam('Trip not found.'));
        app.get('/trips/:id', (_req, res) => { handlerCalls += 1; res.sendStatus(200); });
        app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

        for (const id of [
            '1 OR 1=1', "' OR '1'='1", '00000000-0000-0000-0000-00000000000g',
            '------------------------------------', 'not-a-uuid',
        ]) {
            const response = await request(app).get(`/trips/${encodeURIComponent(id)}`);
            expect(response.status).toBe(404);
            expect(response.body.message).toBe('Trip not found.');
        }
        expect(handlerCalls).toBe(0);
    });

    it('allows a canonical UUID through to the handler', async () => {
        const app = express();
        app.param('id', uuidRouteParam());
        app.get('/trips/:id', (req, res) => res.json({ id: req.params.id }));
        const id = '11aa2222-3333-4444-8555-666677778888';
        await request(app).get(`/trips/${id}`).expect(200, { id });
    });
});
