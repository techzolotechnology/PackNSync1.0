import 'express-async-errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const { db, notifyUser } = vi.hoisted(() => {
    const db = {
        $queryRaw: vi.fn(),
        $transaction: vi.fn(),
        trip: { findUnique: vi.fn() },
        expense: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
        tripSettlement: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
        tripUpiAddress: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
        user: { findMany: vi.fn() },
    };
    return { db, notifyUser: vi.fn() };
});

vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../utils/notify.js', () => ({ notifyUser }));
vi.mock('../middleware/auth.middleware.js', () => ({
    authenticate: (req, _res, next) => {
        req.user = { id: req.get('x-user-id') || 'payer', name: 'Test payer', role: 'USER' };
        next();
    },
}));

const { expenseRouter } = await import('./expense.routes.js');
const app = express();
app.use(express.json());
app.use('/api/trips', expenseRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));

const trip = {
    id: '11111111-1111-4111-8111-111111111111', title: 'Weekend trip', organizerId: 'organizer',
    members: [{ userId: 'payer', status: 'APPROVED' }, { userId: 'friend', status: 'APPROVED' }],
};

beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation((callback) => callback(db));
    db.trip.findUnique.mockResolvedValue(trip);
    db.$queryRaw.mockResolvedValue([]);
    db.expense.findUnique.mockResolvedValue(null);
    db.expense.findMany.mockResolvedValue([]);
    db.tripSettlement.findMany.mockResolvedValue([]);
    db.user.findMany.mockResolvedValue([
        { id: 'payer', name: 'Test payer', avatarUrl: null },
        { id: 'friend', name: 'Test friend', avatarUrl: null },
    ]);
    db.tripUpiAddress.findMany.mockResolvedValue([]);
});

describe('trip expense API', () => {
    it('rejects SQL-shaped and malformed trip, expense, and settlement IDs before opening a transaction', async () => {
        const cases = [
            ['get', '/api/trips/not-a-uuid/expenses', 'Trip not found.'],
            ['delete', '/api/trips/11111111-1111-4111-8111-111111111111/expenses/not-a-uuid', 'Expense not found.'],
            ['patch', '/api/trips/11111111-1111-4111-8111-111111111111/expenses/settlements/not-a-uuid', 'Payment not found.'],
            ['get', `/api/trips/${encodeURIComponent("' OR 1=1 --")}/expenses`, 'Trip not found.'],
        ];

        for (const [method, path, message] of cases) {
            await request(app)[method](path).expect(404, { message });
        }

        expect(db.$transaction).not.toHaveBeenCalled();
        expect(db.trip.findUnique).not.toHaveBeenCalled();
        expect(db.expense.findFirst).not.toHaveBeenCalled();
        expect(db.tripSettlement.findFirst).not.toHaveBeenCalled();
    });

    it('splits an expense in paise among the selected approved members', async () => {
        db.expense.create.mockImplementation(async ({ data }) => ({
            id: '22222222-2222-4222-8222-222222222222', title: data.title, amount: data.amount, currency: data.currency,
            payer: { id: 'payer', name: 'Test payer', avatarUrl: null },
            shares: data.shares.create,
        }));

        const response = await request(app).post('/api/trips/11111111-1111-4111-8111-111111111111/expenses').send({
            title: 'Fuel', amount: '101.01', category: 'FUEL', participantIds: ['payer', 'friend'], requestId: 'retry-123456',
            payerId: 'friend', ownerId: 'friend', userId: 'friend', isAdmin: true,
        });

        expect(response.status).toBe(201);
        expect(db.expense.create.mock.calls[0][0].data).toMatchObject({ amount: 101.01, currency: 'INR' });
        expect(db.expense.create.mock.calls[0][0].data.payerId).toBe('payer');
        expect(db.expense.create.mock.calls[0][0].data).not.toHaveProperty('ownerId');
        expect(db.expense.create.mock.calls[0][0].data).not.toHaveProperty('userId');
        expect(db.expense.create.mock.calls[0][0].data).not.toHaveProperty('isAdmin');
        expect(db.expense.create.mock.calls[0][0].data.shares.create).toEqual([
            { userId: 'friend', amount: 50.51 }, { userId: 'payer', amount: 50.5 },
        ]);
    });

    it('denies ledger access to a user outside the trip', async () => {
        const response = await request(app).get('/api/trips/11111111-1111-4111-8111-111111111111/expenses/ledger').set('x-user-id', 'outsider');

        expect(response.status).toBe(403);
        expect(db.expense.findMany).not.toHaveBeenCalled();
    });

    it('denies expense creation to a user outside the trip before writing', async () => {
        const response = await request(app).post('/api/trips/11111111-1111-4111-8111-111111111111/expenses')
            .set('x-user-id', 'outsider')
            .send({ title: 'Fuel', amount: 10, participantIds: ['payer'] });

        expect(response.status).toBe(403);
        expect(db.expense.create).not.toHaveBeenCalled();
    });

    it('rejects a split containing a non-member before writing', async () => {
        const response = await request(app).post('/api/trips/11111111-1111-4111-8111-111111111111/expenses')
            .send({ title: 'Fuel', amount: 10, participantIds: ['payer', 'outsider'] });

        expect(response.status).toBe(400);
        expect(db.expense.create).not.toHaveBeenCalled();
    });

    it('rejects inherited or malformed settlement actions before looking up a payment', async () => {
        for (const action of ['constructor', '__proto__', { confirm: true }]) {
            const response = await request(app).patch('/api/trips/11111111-1111-4111-8111-111111111111/expenses/settlements/33333333-3333-4333-8333-333333333333')
                .send({ action });
            expect(response.status).toBe(400);
        }

        expect(db.tripSettlement.findFirst).not.toHaveBeenCalled();
        expect(db.tripSettlement.update).not.toHaveBeenCalled();
    });

    it('does not let a trip member confirm a settlement addressed to another member', async () => {
        db.tripSettlement.findFirst.mockResolvedValue({
            id: '33333333-3333-4333-8333-333333333333', tripId: '11111111-1111-4111-8111-111111111111', senderId: 'payer', recipientId: 'friend', status: 'SUBMITTED',
        });

        const response = await request(app).patch('/api/trips/11111111-1111-4111-8111-111111111111/expenses/settlements/33333333-3333-4333-8333-333333333333')
            .set('x-user-id', 'payer')
            .send({ action: 'confirm' });

        expect(response.status).toBe(404);
        expect(db.tripSettlement.update).not.toHaveBeenCalled();
    });

    it('scopes a modified settlement URL ID to the current trip before updating', async () => {
        db.tripSettlement.findFirst.mockResolvedValue(null);

        const response = await request(app).patch('/api/trips/11111111-1111-4111-8111-111111111111/expenses/settlements/44444444-4444-4444-8444-444444444444')
            .set('x-user-id', 'payer')
            .send({ action: 'confirm' });

        expect(response.status).toBe(404);
        expect(db.tripSettlement.findFirst).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: '44444444-4444-4444-8444-444444444444', tripId: '11111111-1111-4111-8111-111111111111' },
        }));
        expect(db.tripSettlement.update).not.toHaveBeenCalled();
    });

    it('does not let a modified trip URL reach another member\'s expense', async () => {
        const modifiedId = "11111111-1111-4111-8111-111111111111' OR '1'='1";
        const response = await request(app)
            .delete(`/api/trips/${encodeURIComponent(modifiedId)}/expenses/22222222-2222-4222-8222-222222222222`)
            .set('x-user-id', 'outsider');

        expect(response.status).toBe(404);
        expect(db.$transaction).not.toHaveBeenCalled();
        expect(db.expense.findFirst).not.toHaveBeenCalled();
        expect(db.expense.delete).not.toHaveBeenCalled();
    });

    it('does not delete an expense ID when it belongs to a different trip in the URL', async () => {
        db.expense.findFirst.mockResolvedValue(null);
        const response = await request(app)
            .delete('/api/trips/11111111-1111-4111-8111-111111111111/expenses/55555555-5555-4555-8555-555555555555')
            .set('x-user-id', 'payer');

        expect(response.status).toBe(404);
        expect(db.expense.findFirst).toHaveBeenCalledWith({ where: { id: '55555555-5555-4555-8555-555555555555', tripId: '11111111-1111-4111-8111-111111111111' } });
        expect(db.expense.delete).not.toHaveBeenCalled();
    });

    it('does not let an approved non-payer member delete another member expense', async () => {
        const expense = { id: '55555555-5555-4555-8555-555555555555', tripId: trip.id, payerId: 'payer' };
        db.expense.findFirst.mockResolvedValue(expense);
        const response = await request(app)
            .delete(`/api/trips/${trip.id}/expenses/${expense.id}`)
            .set('x-user-id', 'friend');

        expect(response.status).toBe(403);
        expect(db.expense.findFirst).toHaveBeenCalledWith({ where: { id: expense.id, tripId: trip.id } });
        expect(db.expense.delete).not.toHaveBeenCalled();
    });

    it('rejects over-precision amounts before writing', async () => {
        const response = await request(app).post('/api/trips/11111111-1111-4111-8111-111111111111/expenses').send({ title: 'Fuel', amount: '1.001' });

        expect(response.status).toBe(400);
        expect(db.expense.create).not.toHaveBeenCalled();
    });
});
