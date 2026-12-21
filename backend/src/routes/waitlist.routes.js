import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { joinWaitlist } from '../controllers/waitlist.controller.js';

export const waitlistRouter = Router();
waitlistRouter.post('/', rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false }), joinWaitlist);
