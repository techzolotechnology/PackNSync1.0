import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { healthRouter } from './health.routes.js';

vi.mock('../utils/prisma.js', () => ({ prisma: { $queryRaw: vi.fn() } }));

const app = express();
app.use('/health', healthRouter);

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

it('reports ready when PostgreSQL answers', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    await request(app).get('/health/ready').expect(200).expect('Cache-Control', 'no-store').expect({ status: 'ready' });
});

it('reports unavailable without exposing database errors', async () => {
    prisma.$queryRaw.mockRejectedValueOnce(new Error('password and host must stay private'));
    const response = await request(app).get('/health/ready').expect(503);
    expect(response.body).toEqual({ status: 'unavailable' });
    expect(response.text).not.toContain('password');
});

it('growth health confirms exact migration and report shape without returning report rows', async () => {
    vi.stubEnv('NODE_ENV','production');
    vi.stubEnv('WEBSITE_CAMPAIGN_REPORTING_ENABLED','true');
    prisma.$queryRaw.mockResolvedValueOnce([{ready:true,history:true}]).mockResolvedValueOnce([]).mockResolvedValueOnce([{applied:true}]);
    await request(app).get('/health/growth').expect(200).expect('Cache-Control','no-store').expect({status:'ready',migrationRecorded:true});
    expect(prisma.$queryRaw.mock.calls[1][0].join('')).toContain('WHERE FALSE');
    expect(prisma.$queryRaw.mock.calls[2][0].join('')).toContain('20261228190000_website_campaign_growth');
});

it('growth health fails separately if schema readiness or migration record is missing', async () => {
    vi.stubEnv('NODE_ENV','production');
    vi.stubEnv('WEBSITE_CAMPAIGN_REPORTING_ENABLED','true');
    prisma.$queryRaw.mockResolvedValueOnce([{ready:false,history:false}]);
    await request(app).get('/health/growth').expect(503).expect({status:'unavailable',migrationRecorded:false});
    prisma.$queryRaw.mockResolvedValueOnce([{ready:true,history:true}]).mockResolvedValueOnce([]).mockResolvedValueOnce([{applied:false}]);
    await request(app).get('/health/growth').expect(503).expect({status:'unavailable',migrationRecorded:false});
    prisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    await request(app).get('/health/ready').expect(200).expect({status:'ready'});
});
