import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { claimAssignedOffer, myAvailableDiscounts, myOfferPopups } from '../utils/offers.js';

/** Offers sent to the signed-in person. */
export const offerRouter = Router();

// GET /api/offers/mine — rental discounts they can still use
offerRouter.get('/mine', authenticate, async (req, res) => {
    res.json({ success: true, data: await myAvailableDiscounts(req.user.id) });
});

offerRouter.get('/popup', authenticate, async (req, res) => {
    res.json({ success: true, data: await myOfferPopups(req.user.id) });
});

offerRouter.post('/:id/claim', authenticate, async (req, res) => {
    const message = await claimAssignedOffer(req.user.id, req.params.id);
    res.json({ success: true, data: { message } });
});
