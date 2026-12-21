import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const handlers = vi.hoisted(() => ({
    listInspections: vi.fn(), getBookingInspection: vi.fn(), getInspectionImage: vi.fn(),
    reviewInspection: vi.fn(), exportInspection: vi.fn(),
}));

vi.mock('../controllers/damageInspection.controller.js', () => ({
    ...handlers, inspectionEnabled: (_req, _res, next) => next(),
}));
vi.mock('../middleware/inspectionLimiter.js', () => ({ inspectionWriteLimiter: (_req, _res, next) => next() }));

const { adminInspectionsRouter } = await import('./adminInspections.routes.js');
const app = express();
app.use('/api/admin', adminInspectionsRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

describe('admin inspection route identifier validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('rejects malformed booking and image IDs before inspection handlers', async () => {
        await request(app).get('/api/admin/inspections/not-a-uuid').expect(404, { message: 'Inspection not found.' });
        await request(app).get('/api/admin/inspections/99999999-9999-4999-8999-999999999999/images/not-a-uuid')
            .expect(404, { message: 'Inspection image not found.' });

        expect(handlers.getBookingInspection).not.toHaveBeenCalled();
        expect(handlers.getInspectionImage).not.toHaveBeenCalled();
    });

    it('passes valid booking and image UUIDs to the parent-protected handlers', async () => {
        handlers.getInspectionImage.mockImplementation((_req, res) => res.json({ success: true }));
        const bookingId = '99999999-9999-4999-8999-999999999999';
        const imageId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

        await request(app).get(`/api/admin/inspections/${bookingId}/images/${imageId}`).expect(200, { success: true });

        expect(handlers.getInspectionImage.mock.calls[0][0].params).toMatchObject({ bookingId, imageId });
    });
});
