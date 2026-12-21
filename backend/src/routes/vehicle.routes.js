import { Router } from 'express';
import {
    registerVehicle,
    getMyVehicles,
    getVehicleById,
    updateVehicle,
    deleteVehicle,
    uploadVehicleImage,
} from '../controllers/vehicle.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { sanitizeVehicleUpload, vehicleImageUpload } from '../middleware/vehicleUpload.middleware.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

export const vehicleRouter = Router();
vehicleRouter.param('id', uuidRouteParam('Vehicle not found.'));

vehicleRouter.post('/upload-image', authenticate, vehicleImageUpload.single('image'), sanitizeVehicleUpload, uploadVehicleImage);
vehicleRouter.post('/', authenticate, registerVehicle);
vehicleRouter.get('/my', authenticate, getMyVehicles);
vehicleRouter.get('/:id', authenticate, getVehicleById);
vehicleRouter.put('/:id', authenticate, updateVehicle);
vehicleRouter.delete('/:id', authenticate, deleteVehicle);
