export const expenseCategories = [
    ['RIDE', 'Ride'], ['RENTAL', 'Self-drive rental'], ['ACCOMMODATION', 'Stay'],
    ['FUEL', 'Fuel'], ['TRANSPORT', 'Other transport'], ['FOOD', 'Food'],
    ['ACTIVITY', 'Activity'], ['SHOPPING', 'Shopping'], ['OTHER', 'Other'],
];

export const expenseCategoryLabel = (category) =>
    expenseCategories.find(([id]) => id === category)?.[1] ?? 'Other';

export function expenseMoney(amountMinor, currency = 'INR') {
    if (!Number.isFinite(amountMinor)) return '—';
    if (!/^[A-Z]{3}$/i.test(currency)) return (amountMinor / 100).toFixed(2);
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
        .format(amountMinor / 100);
}

export const settlementStatusLabel = {
    OPEN: 'Payment started',
    SUBMITTED: 'Awaiting recipient confirmation',
    CONFIRMED: 'Confirmed',
    CANCELLED: 'Cancelled',
};

export function expenseRequestId(attempt, payload) {
    const fields = JSON.stringify(payload);
    if (attempt.current?.fields !== fields) {
        const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
        attempt.current = { fields, id };
    }
    return attempt.current.id;
}
