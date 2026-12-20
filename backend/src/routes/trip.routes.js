import { Router } from 'express';
import {
    getTrips, getMyOrganizedTrips, getCoverSuggestions, getTripById, getTripCarSuggestions,
    createTrip, updateTrip, deleteTrip,
    requestToJoin, updateMemberStatus, leaveTrip, createTripInvite,
    createAnnouncement, deleteAnnouncement, getTripMessages, getChatUnread, markTripChatRead,
} from '../controllers/trip.controller.js';
import { authenticate, optionalAuth } from '../middleware/auth.middleware.js';
import { getTripBudgetReadiness, saveTripBudgetReadiness } from '../controllers/tripReadiness.controller.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

export const tripRouter = Router();

tripRouter.param('id', uuidRouteParam('Trip not found.'));
tripRouter.param('userId', uuidRouteParam('Trip member not found.'));
tripRouter.param('announcementId', uuidRouteParam('Announcement not found.'));

tripRouter.get('/', optionalAuth, getTrips);
tripRouter.get('/mine', authenticate, getMyOrganizedTrips);
tripRouter.get('/cover-suggestions', authenticate, getCoverSuggestions);
tripRouter.get('/chat-unread', authenticate, getChatUnread);
tripRouter.get('/:id/car-suggestions', optionalAuth, getTripCarSuggestions);
tripRouter.get('/:id/messages', authenticate, getTripMessages);
tripRouter.post('/:id/messages/read', authenticate, markTripChatRead);
tripRouter.get('/:id', optionalAuth, getTripById);
tripRouter.post('/', authenticate, createTrip);
tripRouter.put('/:id', authenticate, updateTrip);
tripRouter.delete('/:id', authenticate, deleteTrip);
tripRouter.post('/:id/join', authenticate, requestToJoin);
tripRouter.get('/:id/budget-readiness', authenticate, getTripBudgetReadiness);
tripRouter.put('/:id/budget-readiness', authenticate, saveTripBudgetReadiness);
tripRouter.post('/:id/invite', authenticate, createTripInvite);
tripRouter.post('/:id/leave', authenticate, leaveTrip);
tripRouter.put('/:id/members/:userId', authenticate, updateMemberStatus);
tripRouter.post('/:id/announcements', authenticate, createAnnouncement);
tripRouter.delete('/:id/announcements/:announcementId', authenticate, deleteAnnouncement);
