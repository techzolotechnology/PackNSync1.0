import { describe, expect, it } from 'vitest';
import { buildExpenseLedger, expenseMinor, settlementLink, splitExpense } from './tripExpenses.js';

const members = new Set(['payer', 'guest', 'organizer']);
const expense = (id, payerId, currency, amount, shares) => ({
    id, payerId, currency, amount, shares: shares.map(([userId, amount]) => ({ userId, amount })),
});

describe('trip expense ledger', () => {
    it('allocates every paise and includes the organizer in the default split', () => {
        expect(expenseMinor('12.34')).toBe(1234);
        expect(expenseMinor('12.345')).toBeNull();
        expect(splitExpense(100, undefined, undefined, members)).toEqual([
            { userId: 'guest', minor: 34 }, { userId: 'organizer', minor: 33 }, { userId: 'payer', minor: 33 },
        ]);
        expect(splitExpense(100, ['organizer', 'guest'], undefined, members)).toEqual([
            { userId: 'guest', minor: 50 }, { userId: 'organizer', minor: 50 },
        ]);
    });

    it('rejects duplicate people, nonmembers, and malformed custom shares', () => {
        expect(() => splitExpense(100, ['guest', 'guest'], undefined, members)).toThrow(/distinct/);
        expect(() => splitExpense(100, ['outsider'], undefined, members)).toThrow(/approved/);
        expect(() => splitExpense(100, undefined, [{ userId: 'guest', amount: '0.80' }], members)).toThrow(/add up/);
        expect(() => splitExpense(100, undefined, [{ userId: 'guest', amount: null }], members)).toThrow(/add up/);
    });

    it('nets reciprocal costs, keeps currencies separate, and subtracts only confirmed transfers', () => {
        const expenses = [
            expense('ride', 'payer', 'INR', 100, [['payer', 50], ['guest', 50]]),
            expense('fuel', 'guest', 'INR', 40, [['payer', 20], ['guest', 20]]),
            expense('stay', 'payer', 'USD', 20, [['guest', 20]]),
        ];
        const confirmed = { senderId: 'guest', recipientId: 'payer', amountMinor: 1000, status: 'CONFIRMED' };
        const result = buildExpenseLedger(expenses, [confirmed, { ...confirmed, status: 'SUBMITTED', amountMinor: 2000 }]);
        expect(result.dues).toEqual([
            { senderId: 'guest', recipientId: 'payer', amountMinor: 2000, currency: 'INR' },
            { senderId: 'guest', recipientId: 'payer', amountMinor: 2000, currency: 'USD' },
        ]);
        expect(result.balances.reduce((sum, { amountMinor }) => sum + amountMinor, 0)).toBe(0);
    });

    it('does not turn inconsistent legacy shares into an amount someone can pay', () => {
        const oldExpense = expense('old', 'payer', 'INR', 20, [['guest', 21]]);
        expect(buildExpenseLedger([oldExpense], [])).toEqual({ dues: [], balances: [], reviewExpenseIds: ['old'] });
    });

    it('encodes the verified settlement fields in the generic UPI link', () => {
        const url = new URL(settlementLink({ id: 'a-b', upiId: 'demo@testbank', recipientName: 'Demo & Co', amountMinor: 255 }));
        expect(url.protocol).toBe('upi:');
        expect(Object.fromEntries(url.searchParams)).toEqual({
            pa: 'demo@testbank', pn: 'Demo & Co', tr: 'ab', tn: 'PickAndSync trip settlement', am: '2.55', cu: 'INR',
        });
    });
});
