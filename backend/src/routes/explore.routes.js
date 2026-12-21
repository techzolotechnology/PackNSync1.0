import { Router } from 'express';
import { draftTrip } from '../controllers/tripAiDraft.controller.js';
import {
    chatExplore,
    clearExploreChat,
    getExploreChat,
    getCurrentExploreChat,
    startExploreChat,
    getExploreExamples,
    getExploreStatus,
    searchExplore,
} from '../controllers/explore.controller.js';
import {
    deleteExplorePlan,
    deleteExplorePlanStop,
    generateExplorePlan,
    getExplorePlan,
    getExplorePlannerMeta,
    listExplorePlans,
    regenerateExplorePlan,
    saveExplorePlanPreview,
    saveExplorePlan,
    updateExplorePlan,
    updateExplorePlanStop,
} from '../controllers/explorePlan.controller.js';
import { authenticate, optionalAuth } from '../middleware/auth.middleware.js';
import { guestPlannerLimiter, paidApiLimiter } from '../middleware/rateLimit.middleware.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

export const exploreRouter = Router();
exploreRouter.param('sessionId', uuidRouteParam('Chat not found.'));
exploreRouter.param('id', uuidRouteParam('Plan not found.'));
exploreRouter.param('stopId', uuidRouteParam('Plan stop not found.'));

exploreRouter.get('/examples', getExploreExamples);
exploreRouter.get('/status', getExploreStatus);
exploreRouter.get('/planner/meta', getExplorePlannerMeta);
exploreRouter.post('/search', optionalAuth, paidApiLimiter, searchExplore);
exploreRouter.post('/chat', optionalAuth, paidApiLimiter, chatExplore);
exploreRouter.post('/chat/trip-draft', optionalAuth, paidApiLimiter, draftTrip);
exploreRouter.post('/chat/start', optionalAuth, paidApiLimiter, startExploreChat);
exploreRouter.post('/chat/clear', optionalAuth, paidApiLimiter, clearExploreChat);
exploreRouter.get('/chat/current', optionalAuth, getCurrentExploreChat);
exploreRouter.get('/chat/:sessionId', optionalAuth, getExploreChat);

exploreRouter.get('/plans', authenticate, listExplorePlans);
exploreRouter.post('/plans/generate', optionalAuth, guestPlannerLimiter, paidApiLimiter, generateExplorePlan);
exploreRouter.post('/plans/save-preview', authenticate, saveExplorePlanPreview);
exploreRouter.get('/plans/:id', authenticate, getExplorePlan);
exploreRouter.put('/plans/:id', authenticate, updateExplorePlan);
exploreRouter.post('/plans/:id/regenerate', authenticate, paidApiLimiter, regenerateExplorePlan);
exploreRouter.post('/plans/:id/save', authenticate, saveExplorePlan);
exploreRouter.delete('/plans/:id', authenticate, deleteExplorePlan);
exploreRouter.patch('/plans/:id/stops/:stopId', authenticate, updateExplorePlanStop);
exploreRouter.delete('/plans/:id/stops/:stopId', authenticate, deleteExplorePlanStop);
