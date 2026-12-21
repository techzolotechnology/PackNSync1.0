import { Router } from 'express';
import { getUserById, updateUser, deleteUser, getUserTrips, uploadAvatar, getMyReferral } from '../controllers/user.controller.js';
import { authenticate, optionalAuth } from '../middleware/auth.middleware.js';
import { sanitizeVehicleUpload, vehicleImageUpload } from '../middleware/vehicleUpload.middleware.js';
import { requireAdminMfaForAdmin } from '../middleware/adminMfa.middleware.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

import { businessRouter } from './rentalBusiness.routes.js';

export const userRouter = Router();
userRouter.param('id', uuidRouteParam('User not found.'));
userRouter.use('/me/business', authenticate, businessRouter);

userRouter.post('/avatar', authenticate, vehicleImageUpload.single('image'), sanitizeVehicleUpload, uploadAvatar);
userRouter.get('/me/referral', authenticate, getMyReferral);
userRouter.get('/:id', optionalAuth, getUserById);
userRouter.get('/:id/trips', optionalAuth, getUserTrips);
userRouter.put('/:id', authenticate, requireAdminMfaForAdmin, updateUser);
userRouter.delete('/:id', authenticate, requireAdminMfaForAdmin, deleteUser);
