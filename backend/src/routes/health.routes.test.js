import express from 'express';
import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';
import { prisma } from '../utils/prisma.js';
import { healthRouter } from './health.routes.js';

vi.mock('../utils/prisma.js', () => ({ prisma: { $queryRaw: vi.fn() } }));

const app = express();
app.use('/health', healthRouter);

beforeEach(() => vi.clearAllMocks());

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
