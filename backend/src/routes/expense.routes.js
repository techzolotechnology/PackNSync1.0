import { Router } from 'express';
import { ExpenseCategory } from '@prisma/client';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireAdminMfaForAdmin } from '../middleware/adminMfa.middleware.js';
import { notifyUser } from '../utils/notify.js';
import { assertTripParticipant } from '../utils/tripAccess.js';
import {
    assertNoPendingTripSettlements, buildExpenseLedger, expenseMinor, lockTripExpenseLedger,
    pendingSettlementStatuses, settlementLink, splitExpense,
} from '../utils/tripExpenses.js';

export const expenseRouter = Router();
const person = { id: true, name: true, avatarUrl: true };
const memberIds = (trip) => new Set([trip.organizerId, ...trip.members.map((m) => m.userId)]);
const paymentPeople = { sender: { select: person }, recipient: { select: person } };

function expenseRows(db, tripId) {
    return db.expense.findMany({
        where: { tripId },
        include: {
            payer: { select: person },
            shares: { include: { user: { select: person } } },
        },
        orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
}

function paymentView({ id, sender, recipient, amountMinor, upiId, reference, status, createdAt }, userId) {
    const canPay = status === 'OPEN' && sender.id === userId;
    return {
        id, sender, recipient, amountMinor, reference, status, createdAt,
        ...(canPay && { upiId, uri: settlementLink({ id, upiId, recipientName: recipient.name, amountMinor }) }),
    };
}

async function changeTripExpenses(req, update) {
    const tripId = req.params.id;
    const result = await prisma.$transaction(async (db) => {
        // Serialize changes that affect a payable amount or the state of its external payment.
        await lockTripExpenseLedger(db, tripId);
        const trip = await assertTripParticipant(tripId, req.user, db);
        return { trip, value: await update(db, trip, memberIds(trip)) };
    });
    const rooms = [...memberIds(result.trip)].map((id) => `user:${id}`);
    req.app.get('io')?.to(rooms).emit('trip_expenses_changed', { tripId });
    return result;
}

expenseRouter.get('/:id/expenses', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    await assertTripParticipant(req.params.id, req.user);
    res.json({ success: true, data: await expenseRows(prisma, req.params.id) });
});

async function getLedger(tripId, user) {
    return prisma.$transaction(async (db) => {
        const trip = await assertTripParticipant(tripId, user, db);
        const ids = [...memberIds(trip)];
        const [expenses, payments, people, addresses] = await Promise.all([
            expenseRows(db, tripId),
            db.tripSettlement.findMany({ where: { tripId }, include: paymentPeople, orderBy: { createdAt: 'desc' } }),
            db.user.findMany({ where: { id: { in: ids }, isBanned: false }, select: person, orderBy: { name: 'asc' } }),
            db.tripUpiAddress.findMany({ where: { tripId }, select: { userId: true, upiId: true } }),
        ]);
        const upiById = new Map(addresses.map(({ userId, upiId }) => [userId, upiId]));
        const pendingPairs = new Set(payments.filter((item) => pendingSettlementStatuses.includes(item.status))
            .map(({ senderId, recipientId }) => JSON.stringify([senderId, recipientId].sort())));
        const { dues, balances, reviewExpenseIds } = buildExpenseLedger(expenses, payments);
        const members = people.map((item) => ({ ...item, hasUpi: upiById.has(item.id) }));
        const peopleById = new Map(members.map((item) => [item.id, item]));
        const names = Object.fromEntries([
            ...expenses.flatMap(({ payer, shares }) => [payer, ...shares.map(({ user: member }) => member)]),
            ...payments.flatMap(({ sender, recipient }) => [sender, recipient]), ...members,
        ].map(({ id, name }) => [id, name]));
        return {
            expenses, balances, reviewExpenseIds, members, names,
            myUpiId: upiById.get(user.id) ?? '',
            dues: dues.map((due) => ({
                ...due,
                pending: pendingPairs.has(JSON.stringify([due.senderId, due.recipientId].sort())),
                upiAvailable: due.currency === 'INR' && peopleById.has(due.senderId) && !!peopleById.get(due.recipientId)?.hasUpi,
            })),
            payments: payments.filter(({ senderId, recipientId }) => user.id === senderId || user.id === recipientId)
                .map((payment) => paymentView(payment, user.id)),
        };
    }, { isolationLevel: 'RepeatableRead' });
}

expenseRouter.get('/:id/expenses/ledger', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ success: true, data: await getLedger(req.params.id, req.user) });
});

expenseRouter.get('/:id/expenses/balances', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    // Preserve the original INR balance response for earlier releases.
    const { balances } = await getLedger(req.params.id, req.user);
    const data = Object.fromEntries(balances.filter(({ currency }) => currency === 'INR')
        .map(({ userId, amountMinor }) => [userId, amountMinor / 100]));
    res.json({ success: true, data });
});

expenseRouter.post('/:id/expenses', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    const { title, amount, currency = 'INR', category = 'OTHER', date, participantIds, splitWith, requestId } = req.body;
    const total = expenseMinor(amount);
    const expenseDate = date ? new Date(date) : new Date();
    if (typeof title !== 'string' || !title.trim()) throw new AppError('Expense title is required.', 400);
    if (!total) throw new AppError('Enter a positive amount with up to two decimal places.', 400);
    if (!Object.values(ExpenseCategory).includes(category)) throw new AppError('Invalid expense category.', 400);
    if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) throw new AppError('Invalid expense currency.', 400);
    if (!Number.isFinite(expenseDate.getTime())) throw new AppError('Enter a valid expense date.', 400);
    if (participantIds !== undefined && !Array.isArray(participantIds)) throw new AppError('Choose a list of trip members.', 400);
    if (requestId !== undefined && (typeof requestId !== 'string' || !/^[a-z0-9-]{10,64}$/.test(requestId))) {
        throw new AppError('Invalid expense request ID.', 400);
    }

    const { trip, value: { expense, created } } = await changeTripExpenses(req, async (db, trip, members) => {
        if (!members.has(req.user.id)) throw new AppError('Join the trip before adding expenses.', 403);
        const key = { tripId: trip.id, payerId: req.user.id, requestId };
        const include = { payer: { select: person }, shares: true };
        if (requestId) {
            const existing = await db.expense.findUnique({ where: { tripId_payerId_requestId: key }, include });
            if (existing) return { expense: existing, created: false };
        }
        const shares = splitExpense(total, participantIds, splitWith, members);
        const added = await db.expense.create({
            data: {
                ...key, title: title.trim().slice(0, 120),
                amount: total / 100, currency, category, date: expenseDate,
                shares: { create: shares.map(({ userId, minor }) => ({ userId, amount: minor / 100 })) },
            },
            include,
        });
        return { expense: added, created: true };
    });
    res.status(created ? 201 : 200).json({ success: true, data: expense });
    if (!created) return;
    void Promise.allSettled(expense.shares.filter(({ userId }) => userId !== req.user.id).map(({ userId }) =>
        notifyUser({
            userId, type: 'EXPENSE_ADDED', title: 'New shared expense',
            body: `${req.user.name} added “${expense.title}” to ${trip.title}.`,
            data: { tripId: trip.id, expenseId: expense.id },
        })));
});

expenseRouter.delete('/:id/expenses/:expenseId', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    await changeTripExpenses(req, async (db, trip) => {
        const expense = await db.expense.findFirst({ where: { id: req.params.expenseId, tripId: trip.id } });
        if (!expense) throw new AppError('Expense not found.', 404);
        if (expense.payerId !== req.user.id && trip.organizerId !== req.user.id && req.user.role !== 'ADMIN') {
            throw new AppError('Only the payer or trip organizer can delete this expense.', 403);
        }
        await assertNoPendingTripSettlements(db, trip.id);
        await db.expense.delete({ where: { id: expense.id } });
    });
    res.json({ success: true, message: 'Expense deleted.' });
});

expenseRouter.put('/:id/expenses/upi', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    const upiId = typeof req.body.upiId === 'string' ? req.body.upiId.trim().toLowerCase() : null;
    if (upiId === null || (upiId && !/^[a-z0-9._-]{2,80}@[a-z0-9][a-z0-9.-]{1,39}$/.test(upiId))) {
        throw new AppError('Enter your UPI ID, such as name@bank.', 400);
    }
    await changeTripExpenses(req, async (db, trip, members) => {
        if (!members.has(req.user.id)) throw new AppError('Join the trip before adding payment details.', 403);
        const key = { tripId: trip.id, userId: req.user.id };
        const current = await db.tripUpiAddress.findUnique({ where: { tripId_userId: key } });
        if ((current?.upiId ?? '') === upiId) return;
        const incoming = await db.tripSettlement.findFirst({
            where: { tripId: trip.id, recipientId: req.user.id, status: { in: pendingSettlementStatuses } },
            select: { id: true },
        });
        if (incoming) throw new AppError('Resolve incoming trip payments before changing your UPI ID.', 409);
        if (!upiId) return db.tripUpiAddress.deleteMany({ where: key });
        return db.tripUpiAddress.upsert({ where: { tripId_userId: key }, create: { ...key, upiId }, update: { upiId } });
    });
    res.json({ success: true });
});

expenseRouter.post('/:id/expenses/settlements', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    const { recipientId, amount } = req.body;
    const senderId = req.user.id;
    const requestedAmount = amount === undefined ? undefined : expenseMinor(amount);
    if (typeof recipientId !== 'string' || recipientId === senderId || requestedAmount === null || requestedAmount === 0) {
        throw new AppError('Choose a recipient and a positive settlement amount.', 400);
    }
    const { value } = await changeTripExpenses(req, async (db, trip, ids) => {
        if (!ids.has(senderId) || !ids.has(recipientId)) throw new AppError('Both people must be approved trip members.', 403);
        const tripId = trip.id;
        const existing = await db.tripSettlement.findFirst({
            where: {
                tripId, status: { in: pendingSettlementStatuses },
                OR: [{ senderId, recipientId }, { senderId: recipientId, recipientId: senderId }],
            },
            include: paymentPeople,
        });
        if (existing?.senderId === senderId && (requestedAmount === undefined || existing.amountMinor === requestedAmount)) return existing;
        if (existing) throw new AppError('Resolve the pending payment between these members first.', 409);

        const address = await db.tripUpiAddress.findFirst({ where: { tripId, userId: recipientId, user: { isBanned: false } } });
        if (!address) throw new AppError('Ask this member to add their UPI ID for this trip.', 409);
        const [expenses, confirmed] = await Promise.all([
            expenseRows(db, tripId),
            db.tripSettlement.findMany({ where: { tripId, status: 'CONFIRMED' } }),
        ]);
        const { dues } = buildExpenseLedger(expenses, confirmed);
        const due = dues.find((item) => item.senderId === senderId && item.recipientId === recipientId && item.currency === 'INR');
        if (!due) throw new AppError('There is no INR balance to pay to this member.', 409);
        const amountMinor = requestedAmount ?? due.amountMinor;
        if (amountMinor > Math.min(due.amountMinor, 2147483647)) throw new AppError('Choose an amount within the current balance.', 409);
        return db.tripSettlement.create({
            data: { tripId, senderId, recipientId, amountMinor, upiId: address.upiId },
            include: paymentPeople,
        });
    });
    res.set('Cache-Control', 'private, no-store');
    res.status(201).json({ success: true, data: paymentView(value, senderId) });
});

const transitions = {
    submit: { actor: 'senderId', before: 'OPEN', after: 'SUBMITTED' },
    cancel: { actor: 'senderId', before: 'OPEN', after: 'CANCELLED' },
    confirm: { actor: 'recipientId', before: 'SUBMITTED', after: 'CONFIRMED' },
    decline: { actor: 'recipientId', before: 'SUBMITTED', after: 'CANCELLED' },
};

expenseRouter.patch('/:id/expenses/settlements/:settlementId', authenticate, requireAdminMfaForAdmin, async (req, res) => {
    const { action } = req.body;
    if (!Object.hasOwn(transitions, action)) throw new AppError('Invalid settlement action.', 400);
    const { actor, before, after } = transitions[action];
    const reference = action === 'submit' ? String(req.body.reference ?? '').trim() : undefined;
    if (action === 'submit' && !/^\d{12}$/.test(reference)) {
        throw new AppError('Enter the 12-digit UPI reference from the completed payment.', 400);
    }

    let result;
    try {
        result = await changeTripExpenses(req, async (db, trip) => {
            const payment = await db.tripSettlement.findFirst({
                where: { id: req.params.settlementId, tripId: trip.id },
                include: paymentPeople,
            });
            if (!payment || payment[actor] !== req.user.id) throw new AppError('Payment not found.', 404);
            if (payment.status === after && (reference === undefined || payment.reference === reference)) return { payment, changed: false };
            if (payment.status !== before) throw new AppError('This payment has already changed. Refresh and check its status.', 409);
            const updated = await db.tripSettlement.update({
                where: { id: payment.id },
                data: { status: after, reference },
                include: paymentPeople,
            });
            return { payment: updated, changed: true };
        });
    } catch (error) {
        if (error.code === 'P2002' && action === 'submit') throw new AppError('This UPI reference is already recorded.', 409);
        throw error;
    }
    const { value: { payment, changed }, trip } = result;
    res.set('Cache-Control', 'private, no-store');
    res.json({ success: true, data: paymentView(payment, req.user.id) });
    if (changed && (action === 'submit' || action === 'confirm')) {
        const isSubmitted = action === 'submit';
        void notifyUser({
            userId: isSubmitted ? payment.recipientId : payment.senderId,
            type: 'TRIP_UPDATE',
            title: isSubmitted ? 'Check your trip reimbursement' : 'Trip reimbursement confirmed',
            body: isSubmitted ? `Check the UPI payment for ${trip.title} and confirm it if it arrived.` : `Your UPI payment for ${trip.title} was confirmed.`,
            data: { tripId: trip.id },
        }).catch(() => {});
    }
});
