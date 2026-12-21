import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const handlers = vi.hoisted(() => Object.fromEntries([
    'createListing', 'getListings', 'getListingById', 'getCarSuggestions', 'bookRental', 'getMyBookings', 'getHostBookings',
    'cancelBooking', 'respondToBooking', 'payBooking', 'quoteBooking', 'getMyEarnings', 'getHostListings', 'updateHostListing',
    'postCheckinInspection', 'postCheckoutInspection', 'getBookingInspection', 'postFileClaim', 'confirmInspection',
    'disputeInspection', 'getInspectionImage', 'exportInspection', 'createDriverReview', 'getDriverReviews',
].map((name) => [name, vi.fn()])));

vi.mock('../controllers/rental.controller.js', () => handlers);
vi.mock('../controllers/hostListing.controller.js', () => ({ getHostListings: handlers.getHostListings, updateHostListing: handlers.updateHostListing }));
vi.mock('../controllers/damageInspection.controller.js', () => ({
    postCheckinInspection: handlers.postCheckinInspection, postCheckoutInspection: handlers.postCheckoutInspection,
    getBookingInspection: handlers.getBookingInspection, postFileClaim: handlers.postFileClaim,
    confirmInspection: handlers.confirmInspection, disputeInspection: handlers.disputeInspection,
    getInspectionImage: handlers.getInspectionImage, exportInspection: handlers.exportInspection,
    inspectionEnabled: (_req, _res, next) => next(),
}));
vi.mock('../controllers/driverReview.controller.js', () => ({ createDriverReview: handlers.createDriverReview, getDriverReviews: handlers.getDriverReviews }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => { req.user = { id: 'user-a', role: 'USER' }; next(); },
    optionalAuth: (_req, _res, next) => next(),
}));
vi.mock('../middleware/adminMfa.middleware.js', () => ({ requireAdminMfa: (_req, _res, next) => next() }));
vi.mock('../middleware/inspectionLimiter.js', () => ({ inspectionWriteLimiter: (_req, _res, next) => next() }));

const { rentalRouter } = await import('./rental.routes.js');
const app = express();
app.use('/api/rentals', rentalRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('rental route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed and SQL-shaped listing, booking, driver, and image IDs before handlers', async () => {
        const validBookingId = '11111111-1111-4111-8111-111111111111';
        const cases = [
            ['get', '/api/rentals/listings/not-a-uuid', 'Rental resource not found.'],
            ['post', '/api/rentals/bookings/not-a-uuid/pay', 'Rental resource not found.'],
            ['patch', `/api/rentals/bookings/${validBookingId}/cancel`, null],
            ['get', `/api/rentals/bookings/${validBookingId}/inspection/images/not-a-uuid`, 'Inspection image not found.'],
            ['get', `/api/rentals/drivers/${encodeURIComponent("' OR 1=1 --")}/reviews`, 'Driver not found.'],
        ];

        for (const [method, path, message] of cases) {
            if (message) await request(app)[method](path).expect(404, { message });
        }

        expect(handlers.getListingById).not.toHaveBeenCalled();
        expect(handlers.payBooking).not.toHaveBeenCalled();
        expect(handlers.getInspectionImage).not.toHaveBeenCalled();
        expect(handlers.getDriverReviews).not.toHaveBeenCalled();
    });

    it('passes a well-formed booking ID to its existing cancellation authorization handler', async () => {
        handlers.cancelBooking.mockImplementation((_req, res) => res.json({ success: true }));
        const id = '11111111-1111-4111-8111-111111111111';

        await request(app).patch(`/api/rentals/bookings/${id}/cancel`).expect(200, { success: true });

        expect(handlers.cancelBooking).toHaveBeenCalledOnce();
        expect(handlers.cancelBooking.mock.calls[0][0].params.id).toBe(id);
    });
});
