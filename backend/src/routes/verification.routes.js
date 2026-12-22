import { Router } from 'express';
import { submitVerificationDocuments, getVerificationStatus, acceptPolicy, getPolicyStatus } from '../controllers/verification.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { verificationUpload } from '../middleware/verificationUpload.middleware.js';
import { verificationUploadLimiter } from '../middleware/rateLimit.middleware.js';

export const verificationRouter = Router();

verificationRouter.post('/documents', authenticate, verificationUploadLimiter, verificationUpload.fields([
    { name: 'front', maxCount: 1 },
    { name: 'back', maxCount: 1 },
    { name: 'vehiclePhotos', maxCount: 8 },
]), submitVerificationDocuments);
verificationRouter.get('/status', authenticate, getVerificationStatus);
verificationRouter.get('/policies/status', authenticate, getPolicyStatus);
verificationRouter.post('/policies/accept', authenticate, acceptPolicy);
