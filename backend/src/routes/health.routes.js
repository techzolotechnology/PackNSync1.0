import { Router } from 'express';
import { prisma } from '../utils/prisma.js';
import rateLimit from 'express-rate-limit';
import { probeCampaignReporting } from '../utils/websiteGrowthStore.js';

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

// Separate, cheap feature readiness signal; never exposes report data or changes
// the overall API readiness used by the hosting service.
healthRouter.get('/growth', rateLimit({ windowMs:60_000, limit:30, standardHeaders:true, legacyHeaders:false }), async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const result = await probeCampaignReporting(prisma);
        res.status(result.status === 'unavailable' ? 503 : 200).json(result);
    } catch {
        res.status(503).json({ status:'unavailable', migrationRecorded:false });
    }
});
