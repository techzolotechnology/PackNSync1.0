import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';
import { listSavedPlaces, removeSavedPlace, savePlace } from '../controllers/savedPlace.controller.js';

export const savedPlaceRouter = Router();
savedPlaceRouter.param('id', uuidRouteParam('Saved place not found.'));
savedPlaceRouter.use(authenticate);
savedPlaceRouter.get('/', listSavedPlaces);
savedPlaceRouter.post('/', savePlace);
savedPlaceRouter.delete('/:id', removeSavedPlace);
