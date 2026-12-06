import { AppError } from './AppError.js';

export const pendingSettlementStatuses = ['OPEN', 'SUBMITTED'];

export function lockTripExpenseLedger(db, tripId) {
    return db.$queryRaw`SELECT id FROM "trips" WHERE id = ${tripId} FOR UPDATE`;
}

export async function assertNoPendingTripSettlements(db, tripId, userId) {
    const pending = await db.tripSettlement.findFirst({
        where: {
            tripId, status: { in: pendingSettlementStatuses },
            ...(userId && { OR: [{ senderId: userId }, { recipientId: userId }] }),
        },
        select: { id: true },
    });
    if (pending) throw new AppError('Resolve pending trip payments before making this change.', 409);
}

// Expenses already use major units in the API and database. Do all arithmetic in cents/paise.
export function expenseMinor(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(String(value))) return null;
    const amount = Math.round(Number(value) * 100);
    return amount <= 2147483647 ? amount : null;
}

export function splitExpense(total, participantIds, splitWith, memberIds) {
    if (splitWith !== undefined && !Array.isArray(splitWith)) {
        throw new AppError('Provide a list of expense shares.', 400);
    }
    const shares = splitWith ?? (participantIds ?? [...memberIds]).map((userId) => ({ userId }));
    if (!shares.length || shares.length > memberIds.size) {
        throw new AppError('Choose at least one trip member for this expense.', 400);
    }
    const ids = new Set(shares.map((share) => share?.userId));
    if (ids.size !== shares.length || [...ids].some((id) => !memberIds.has(id))) {
        throw new AppError('Choose distinct approved trip members to split with.', 400);
    }
    if (splitWith) {
        const amounts = shares.map(({ userId, amount }) => ({ userId, minor: expenseMinor(amount) }));
        if (amounts.some(({ minor }) => minor === null) || amounts.reduce((sum, { minor }) => sum + minor, 0) !== total) {
            throw new AppError('Expense shares must add up to the total amount.', 400);
        }
        return amounts;
    }
    const base = Math.floor(total / ids.size);
    const remainder = total % ids.size;
    return [...ids].sort().map((userId, index) => ({ userId, minor: base + Number(index < remainder) }));
}

export function buildExpenseLedger(expenses, settlements) {
    const pairs = new Map();
    const net = new Map();
    const reviewExpenseIds = [];

    function adjust(from, to, currency, amountMinor) {
        if (from === to || !amountMinor) return;
        const [first, second] = [from, to].sort();
        const key = JSON.stringify([first, second, currency]);
        const pair = pairs.get(key) ?? { first, second, currency, signedMinor: 0 };
        pair.signedMinor += from === first ? amountMinor : -amountMinor;
        pairs.set(key, pair);
    }

    for (const expense of expenses) {
        const currency = String(expense.currency || '').trim().toUpperCase();
        const total = expenseMinor(expense.amount);
        const shares = expense.shares.map((share) => ({ userId: share.userId, minor: expenseMinor(share.amount) }));
        if (!/^[A-Z]{3}$/.test(currency) || !total || shares.some(({ minor }) => minor === null)
            || shares.reduce((sum, { minor }) => sum + minor, 0) !== total) {
            reviewExpenseIds.push(expense.id);
            continue;
        }
        for (const share of shares) adjust(share.userId, expense.payerId, currency, share.minor);
    }

    for (const payment of settlements) {
        if (payment.status === 'CONFIRMED') adjust(payment.recipientId, payment.senderId, 'INR', payment.amountMinor);
    }

    const dues = [];
    for (const { first, second, currency, signedMinor } of pairs.values()) {
        if (!signedMinor) continue;
        const senderId = signedMinor > 0 ? first : second;
        const recipientId = signedMinor > 0 ? second : first;
        const amountMinor = Math.abs(signedMinor);
        dues.push({ senderId, recipientId, currency, amountMinor });
        for (const [userId, delta] of [[senderId, -amountMinor], [recipientId, amountMinor]]) {
            const key = JSON.stringify([userId, currency]);
            const balance = net.get(key) ?? { userId, currency, amountMinor: 0 };
            balance.amountMinor += delta;
            net.set(key, balance);
        }
    }
    return { dues, balances: [...net.values()], reviewExpenseIds };
}

export function settlementLink({ id, upiId, recipientName, amountMinor }) {
    const query = Object.entries({
        pa: upiId, pn: recipientName, tr: id.replaceAll('-', ''), tn: 'PickAndSync trip settlement',
        am: (amountMinor / 100).toFixed(2), cu: 'INR',
    }).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
    return `upi://pay?${query}`;
}
