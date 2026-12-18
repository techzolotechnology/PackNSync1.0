import { Router } from 'express';
import { prisma } from '../utils/prisma.js';

export const healthRouter = Router();

healthRouter.get('/ready', async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.json({ status: 'ready' });
    } catch {
        res.status(503).json({ status: 'unavailable' });
    }
});
