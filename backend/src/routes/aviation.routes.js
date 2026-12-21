import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { aircraftUpload, sanitizeAircraftDocument } from '../middleware/aircraftUpload.middleware.js';
import { requireAircraftOwner, updateAircraft, uploadAircraftDocument, submitAircraft, publishAircraft, listPublicAircraft, createCharterInquiry, hostCharterInquiries, myCharterInquiries, respondToCharterInquiry, cancelCharterInquiry, listAircraftReviews, reviewAircraft, readAircraftDocument } from '../controllers/aviation.controller.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

export const aviationRouter = Router();
aviationRouter.param('id', uuidRouteParam('Charter request not found.'));
aviationRouter.param('vehicleId', uuidRouteParam('Aircraft not found.'));
aviationRouter.get('/aircraft', listPublicAircraft);
aviationRouter.get('/inquiries/host', authenticate, hostCharterInquiries);
aviationRouter.get('/inquiries/my', authenticate, myCharterInquiries);
aviationRouter.patch('/inquiries/:id/respond', authenticate, respondToCharterInquiry);
aviationRouter.patch('/inquiries/:id/cancel', authenticate, cancelCharterInquiry);
aviationRouter.post('/aircraft/:id/inquiries', authenticate, createCharterInquiry);
aviationRouter.put('/aircraft/:vehicleId', authenticate, requireAircraftOwner, updateAircraft);
aviationRouter.post('/aircraft/:vehicleId/documents/:kind', authenticate, requireAircraftOwner, aircraftUpload.single('rcImage'), sanitizeAircraftDocument, uploadAircraftDocument);
aviationRouter.post('/aircraft/:vehicleId/submit', authenticate, requireAircraftOwner, submitAircraft);
aviationRouter.patch('/aircraft/:vehicleId/publish', authenticate, requireAircraftOwner, publishAircraft);

// Mounted after the admin role and MFA gates in admin.routes.js.
export const aviationAdminRouter = Router();
aviationAdminRouter.param('vehicleId', uuidRouteParam('Aircraft not found.'));
aviationAdminRouter.get('/aviation', listAircraftReviews);
aviationAdminRouter.patch('/aviation/:vehicleId/review', reviewAircraft);
aviationAdminRouter.get('/aviation/:vehicleId/documents/:kind', readAircraftDocument);
