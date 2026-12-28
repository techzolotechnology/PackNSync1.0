import { Router } from 'express';
import Stripe from 'stripe';
import { prisma } from '../utils/prisma.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { AppError } from '../utils/AppError.js';

export const paymentRouter = Router();
const STRIPE_CURRENCIES = new Set(['usd','inr']);

function getStripe() {
    if (!process.env.STRIPE_SECRET_KEY) {
        throw new AppError('Stripe payments are not configured.', 503);
    }
    return new Stripe(process.env.STRIPE_SECRET_KEY);
}

// POST /api/payments/create-intent
paymentRouter.post('/create-intent', authenticate, async (req, res) => {
    const { amount, currency = 'usd', tripId } = req.body || {};
    const value = Number(amount);
    const minor = Math.round(value * 100);
    if (!Number.isFinite(value) || typeof amount === 'boolean' || minor < 1 || value > 1000000 || Math.abs(value * 100 - minor) > 0.000001) {
        throw new AppError('Enter a valid amount with at most two decimal places.', 400);
    }
    const code = typeof currency === 'string' ? currency.toLowerCase() : '';
    if (!STRIPE_CURRENCIES.has(code)) throw new AppError('Unsupported Stripe payment currency.', 400);
    if (tripId !== undefined && tripId !== null && tripId !== '') {
        if (typeof tripId !== 'string' || tripId.length > 100) throw new AppError('Invalid trip.', 400);
        const trip = await prisma.trip.findUnique({
            where: { id: tripId },
            select: { organizerId: true, members: { where: { userId: req.user.id, status: 'APPROVED' }, select: { id: true }, take: 1 } },
        });
        if (!trip || (trip.organizerId !== req.user.id && !trip.members.length)) throw new AppError('Trip not found.', 404);
    }
    const stripe = getStripe();

    const paymentIntent = await stripe.paymentIntents.create({
        amount: minor, // two-decimal currency minor units
        currency: code,
        metadata: { userId: req.user.id, tripId: tripId || '' },
    });

    res.json({ success: true, clientSecret: paymentIntent.client_secret });
});

// POST /api/payments/webhook — Stripe webhook
paymentRouter.post('/webhook', async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const stripe = getStripe();
    let event;

    try {
        event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        return res.status(400).send('Invalid webhook signature.');
    }

    if (event.type === 'payment_intent.succeeded') {
        const intent = event.data.object;
        if (!intent.metadata?.userId || !STRIPE_CURRENCIES.has(intent.currency) || !Number.isSafeInteger(intent.amount_received) || intent.amount_received < 1) {
            return res.status(400).json({ received: false });
        }
        // upsert: Stripe retries webhooks, and a duplicate insert would 409 forever.
        await prisma.payment.upsert({
            where: { stripePaymentId: intent.id },
            update: {},
            create: {
                userId: intent.metadata.userId,
                tripId: intent.metadata.tripId || null,
                stripePaymentId: intent.id,
                amount: intent.amount_received / 100,
                currency: intent.currency,
                status: 'succeeded',
            },
        });
    }

    res.json({ received: true });
});
