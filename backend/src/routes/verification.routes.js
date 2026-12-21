import { Router } from 'express';
import {
    submitVerification,
    getVerificationStatus,
    acceptPolicy,
    getPolicyStatus,
    uploadRcForOcr,
    withdrawVerification,
} from '../controllers/verification.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { rcUpload } from '../middleware/rcUpload.middleware.js';
import { verificationUpload } from '../middleware/verificationUpload.middleware.js';
import { uuidRouteParam } from '../middleware/uuidRouteParam.js';

export const verificationRouter = Router();
verificationRouter.param('id', uuidRouteParam('Verification not found.'));

verificationRouter.post('/submit', authenticate, verificationUpload.single('document'), submitVerification);
verificationRouter.post('/rc/upload', authenticate, rcUpload.single('rcImage'), uploadRcForOcr);
verificationRouter.get('/status', authenticate, getVerificationStatus);
verificationRouter.post('/:id/withdraw', authenticate, withdrawVerification);
verificationRouter.get('/policies/status', authenticate, getPolicyStatus);
verificationRouter.post('/policies/accept', authenticate, acceptPolicy);
