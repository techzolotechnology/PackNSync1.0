import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const handlers = vi.hoisted(() => Object.fromEntries([
    'draftTrip', 'chatExplore', 'clearExploreChat', 'getExploreChat', 'getCurrentExploreChat', 'startExploreChat',
    'getExploreExamples', 'getExploreStatus', 'searchExplore', 'deleteExplorePlan', 'deleteExplorePlanStop',
    'generateExplorePlan', 'getExplorePlan', 'getExplorePlannerMeta', 'listExplorePlans', 'regenerateExplorePlan',
    'saveExplorePlanPreview', 'saveExplorePlan', 'updateExplorePlan', 'updateExplorePlanStop',
].map((name) => [name, vi.fn()])));

vi.mock('../controllers/tripAiDraft.controller.js', () => ({ draftTrip: handlers.draftTrip }));
vi.mock('../controllers/explore.controller.js', () => ({
    chatExplore: handlers.chatExplore, clearExploreChat: handlers.clearExploreChat,
    getExploreChat: handlers.getExploreChat, getCurrentExploreChat: handlers.getCurrentExploreChat,
    startExploreChat: handlers.startExploreChat, getExploreExamples: handlers.getExploreExamples,
    getExploreStatus: handlers.getExploreStatus, searchExplore: handlers.searchExplore,
}));
vi.mock('../controllers/explorePlan.controller.js', () => ({
    deleteExplorePlan: handlers.deleteExplorePlan, deleteExplorePlanStop: handlers.deleteExplorePlanStop,
    generateExplorePlan: handlers.generateExplorePlan, getExplorePlan: handlers.getExplorePlan,
    getExplorePlannerMeta: handlers.getExplorePlannerMeta, listExplorePlans: handlers.listExplorePlans,
    regenerateExplorePlan: handlers.regenerateExplorePlan, saveExplorePlanPreview: handlers.saveExplorePlanPreview,
    saveExplorePlan: handlers.saveExplorePlan, updateExplorePlan: handlers.updateExplorePlan,
    updateExplorePlanStop: handlers.updateExplorePlanStop,
}));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'user-a', role: 'USER' }; next(); },
    optionalAuth: (_req, _res, next) => next(),
}));
vi.mock('../middleware/rateLimit.middleware.js', () => ({
    guestPlannerLimiter: (_req, _res, next) => next(), paidApiLimiter: (_req, _res, next) => next(),
}));

const { exploreRouter } = await import('./explore.routes.js');
const app = express();
app.use('/api/explore', exploreRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('explore route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed plan, stop, and SQL-shaped chat-session IDs before handlers', async () => {
        const planId = '88888888-8888-4888-8888-888888888888';
        const cases = [
            ['get', '/api/explore/plans/not-a-uuid', 'Plan not found.'],
            ['patch', `/api/explore/plans/${planId}/stops/not-a-uuid`, 'Plan stop not found.'],
            ['get', `/api/explore/chat/${encodeURIComponent("' OR 1=1 --")}`, 'Chat not found.'],
        ];

        for (const [method, path, message] of cases) {
            await request(app)[method](path).expect(404, { message });
        }

        expect(handlers.getExplorePlan).not.toHaveBeenCalled();
        expect(handlers.updateExplorePlanStop).not.toHaveBeenCalled();
        expect(handlers.getExploreChat).not.toHaveBeenCalled();
    });

    it('passes valid plan IDs to the existing authenticated owner-check handler', async () => {
        handlers.getExplorePlan.mockImplementation((_req, res) => res.json({ success: true }));
        const id = '88888888-8888-4888-8888-888888888888';

        await request(app).get(`/api/explore/plans/${id}`).expect(200, { success: true });

        expect(handlers.getExplorePlan.mock.calls[0][0].params.id).toBe(id);
    });
});
