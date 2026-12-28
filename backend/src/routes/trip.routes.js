import { Router } from 'express';
import {
    getTrips, getMyOrganizedTrips, getCoverSuggestions, getTripById, getTripCarSuggestions,
    createTrip, updateTrip, deleteTrip,
    requestToJoin, updateMemberStatus, leaveTrip, createTripInvite,
    createAnnouncement, deleteAnnouncement, getTripMessages, getChatUnread, markTripChatRead,
} from '../controllers/trip.controller.js';
import { authenticate, optionalAuth } from '../middleware/auth.middleware.js';
import { requireAdminMfaForAdmin } from '../middleware/adminMfa.middleware.js';
import { getTripBudgetReadiness, saveTripBudgetReadiness } from '../controllers/tripReadiness.controller.js';

export const tripRouter = Router();

tripRouter.get('/', optionalAuth, getTrips);
tripRouter.get('/mine', authenticate, requireAdminMfaForAdmin, getMyOrganizedTrips);
tripRouter.get('/cover-suggestions', authenticate, requireAdminMfaForAdmin, getCoverSuggestions);
tripRouter.get('/chat-unread', authenticate, requireAdminMfaForAdmin, getChatUnread);
tripRouter.get('/:id/car-suggestions', optionalAuth, getTripCarSuggestions);
tripRouter.get('/:id/messages', authenticate, requireAdminMfaForAdmin, getTripMessages);
tripRouter.post('/:id/messages/read', authenticate, requireAdminMfaForAdmin, markTripChatRead);
tripRouter.get('/:id', optionalAuth, getTripById);
tripRouter.post('/', authenticate, requireAdminMfaForAdmin, createTrip);
tripRouter.put('/:id', authenticate, requireAdminMfaForAdmin, updateTrip);
tripRouter.delete('/:id', authenticate, requireAdminMfaForAdmin, deleteTrip);
tripRouter.post('/:id/join', authenticate, requireAdminMfaForAdmin, requestToJoin);
tripRouter.get('/:id/budget-readiness', authenticate, requireAdminMfaForAdmin, getTripBudgetReadiness);
tripRouter.put('/:id/budget-readiness', authenticate, requireAdminMfaForAdmin, saveTripBudgetReadiness);
tripRouter.post('/:id/invite', authenticate, requireAdminMfaForAdmin, createTripInvite);
tripRouter.post('/:id/leave', authenticate, requireAdminMfaForAdmin, leaveTrip);
tripRouter.put('/:id/members/:userId', authenticate, requireAdminMfaForAdmin, updateMemberStatus);
tripRouter.post('/:id/announcements', authenticate, requireAdminMfaForAdmin, createAnnouncement);
tripRouter.delete('/:id/announcements/:announcementId', authenticate, requireAdminMfaForAdmin, deleteAnnouncement);
