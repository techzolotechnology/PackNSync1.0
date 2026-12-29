import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { parseGrowthEvent } from '../../../shared/websiteGrowth.mjs';
import { prisma } from '../utils/prisma.js';
import { websiteGrowthRouter } from './websiteGrowth.routes.js';

vi.mock('../utils/prisma.js', () => ({ prisma: { $executeRaw: vi.fn() } }));

const app = express();
app.use('/growth', websiteGrowthRouter);
const search = { event: 'rental_search', source: 'Google', landing: 'Rentals', market: 'Gurugram', vehicle: 'car' };

describe('website growth ingestion', () => {
    it('rejects nonstandard dimensions and drops details from non-rental events', () => {
        expect(parseGrowthEvent({ ...search, market: 'My home address' })).toBeNull();
        expect(parseGrowthEvent({ ...search, event: ['rental_search'] })).toBeNull();
        expect(parseGrowthEvent({ ...search, event: 'trip_created', token: 'private' })).toEqual({
            event: 'trip_created', source: 'Google', landing: 'Rentals', market: '', vehicle: '',
        });
        expect(parseGrowthEvent({ event: 'budget_readiness_saved', source: 'App', landing: 'Trips', budgetCeiling: 15000 })).toEqual({
            event: 'budget_readiness_saved', source: 'App', landing: 'Trips', market: '', vehicle: '',
        });
        expect(parseGrowthEvent({ event: 'inspection_evidence_submitted', source: 'App', landing: 'Host app', bookingId: 'private' })).toEqual({
            event: 'inspection_evidence_submitted', source: 'App', landing: 'Host app', market: '', vehicle: '',
        });
    });

    it('stores only the approved dimensions and honors browser privacy signals', async () => {
        prisma.$executeRaw.mockClear();
        await request(app).post('/growth').set('Sec-GPC', '1').send(search).expect(204);
        await request(app).post('/growth').send({ ...search, market: 'Unknown' }).expect(400);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();

        await request(app).post('/growth').send({ ...search, email: 'ignored@example.com' }).expect(204);
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
        expect(prisma.$executeRaw.mock.calls[0].slice(1)).toEqual(['rental_search', 'Google', 'Rentals', 'Gurugram', 'car']);
    });
});

describe('campaign action ingestion', () => {
    const event = { event: 'trip_created', source: 'SEO', landing: 'Trip planner', campaign: 'weekend-trip' };
    it('validates campaign key/source/event and drops personal fields', () => {
        expect(parseGrowthEvent({ ...event, email: 'ignored@example.com', userId: 'private' })).toEqual({
            ...event, market: '', vehicle: '',
        });
        expect(parseGrowthEvent({ ...event, campaign: 'someone@example.com' })).not.toHaveProperty('campaign');
        expect(parseGrowthEvent({ ...event, campaign: 'call-9876543210' })).not.toHaveProperty('campaign');
        expect(parseGrowthEvent({ ...event, source: 'Direct' })).not.toHaveProperty('campaign');
        expect(parseGrowthEvent({ ...event, event: 'rental_search', market: 'Delhi', vehicle: 'car' })).not.toHaveProperty('campaign');
    });
    it('records planner screen views with bounded new public landing labels only', async () => {
        prisma.$executeRaw.mockClear();
        const view = { event:'planner_viewed', source:'SEO', landing:'Destinations', campaign:'weekend-trip' };
        await request(app).post('/growth').set('Sec-GPC', '1').send(view).expect(204);
        await request(app).post('/growth').send({...view, landing:'/destinations/private-token'}).expect(400);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
        await request(app).post('/growth').send({...view, invite:'private-token', email:'ignored@example.com'}).expect(204);
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
        const [sql,...bindings] = prisma.$executeRaw.mock.calls[0];
        expect(sql.join('')).toContain("draft.value->>'status' = 'approved'");
        expect(bindings).toEqual(['planner_viewed','SEO','Destinations','','','planner_viewed','SEO','weekend-trip','weekend-trip','SEO']);
    });
    it('falls back to the legacy aggregate exactly once if campaign storage is not migrated', async () => {
        prisma.$executeRaw.mockClear();
        prisma.$executeRaw.mockRejectedValueOnce({ code: 'P2010', meta: { code: '42P01' } });
        await request(app).post('/growth').send(event).expect(204);
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
        expect(prisma.$executeRaw.mock.calls[0][0].join('')).toContain('WITH overall AS');
        expect(prisma.$executeRaw.mock.calls[1].slice(1)).toEqual(['trip_created','SEO','Trip planner','','']);
    });
    it('uses a single parameterized statement with workspace approval, source binding and legacy count', async () => {
        prisma.$executeRaw.mockClear();
        await request(app).post('/growth').set('DNT','1').send(event).expect(204);
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
        await request(app).post('/growth').send({ ...event, email: 'ignored@example.com' }).expect(204);
        const [sql, ...bindings] = prisma.$executeRaw.mock.calls[0];
        expect(sql.join('')).toContain('WITH overall AS');
        expect(sql.join('')).toContain("draft.value->>'status' = 'approved'");
        expect(sql.join('')).toContain("draft.value->>'channel' = ");
        expect(bindings).toEqual(['trip_created','SEO','Trip planner','','','trip_created','SEO','weekend-trip','weekend-trip','SEO']);
    });
});
