/**
 * Trip cost splitter: who paid what, who owes what, and suggested transfers.
 * Works in integer paise so totals always add up exactly.
 *
 * people:   [{ id, name }]
 * expenses: [{ id, title, amount, paidBy, splitAmong: [personId] }]
 */

const toPaise = (rupees) => Math.round((Number(rupees) || 0) * 100);
const toRupees = (paise) => paise / 100;

export const MAX_SPLIT_PEOPLE = 30;
export const MAX_SPLIT_EXPENSES = 200;

export function parseSplitAmount(input) {
    const value = String(input).trim();
    if (!/^(?:\d{1,8}(?:\.\d{1,2})?|\.\d{1,2})$/.test(value)) return null;
    const amount = toPaise(value);
    return amount > 0 && amount <= 1_000_000_000 ? amount : null;
}

export function computeQuickSplit(amount, people) {
    const paise = parseSplitAmount(amount);
    const count = Number(people);
    if (!paise || !/^\d{1,2}$/.test(String(people)) || count < 2 || count > MAX_SPLIT_PEOPLE || paise < count) return null;
    const share = Math.floor(paise / count);
    return { total: paise, count, share, extra: paise % count };
}

/** Split `total` paise across `n` people; leftover paise go to the first ones. */
export function splitEvenly(totalPaise, n) {
    if (n <= 0) return [];
    const base = Math.floor(totalPaise / n);
    const remainder = totalPaise - base * n;
    return Array.from({ length: n }, (_, i) => base + (i < remainder ? 1 : 0));
}

export function computeSplit(people, expenses) {
    const ids = new Set(people.map((p) => p.id));
    const paid = Object.fromEntries(people.map((p) => [p.id, 0]));
    const share = Object.fromEntries(people.map((p) => [p.id, 0]));
    let totalPaise = 0;

    for (const expense of expenses) {
        const amount = toPaise(expense.amount);
        if (amount <= 0 || !ids.has(expense.paidBy)) continue;
        const among = [...new Set((expense.splitAmong || []).filter((id) => ids.has(id)))];
        const participants = among.length ? among : [...ids];

        totalPaise += amount;
        paid[expense.paidBy] += amount;
        splitEvenly(amount, participants.length).forEach((part, i) => {
            share[participants[i]] += part;
        });
    }

    const balances = people.map((p) => ({
        id: p.id,
        name: p.name,
        paid: toRupees(paid[p.id]),
        share: toRupees(share[p.id]),
        net: toRupees(paid[p.id] - share[p.id]), // + gets money back, - owes
    }));

    return { total: toRupees(totalPaise), balances, settlements: settle(people, paid, share) };
}

/** Greedy: biggest debtor pays biggest creditor until everyone is square. */
function settle(people, paid, share) {
    const name = Object.fromEntries(people.map((p) => [p.id, p.name]));
    const creditors = [];
    const debtors = [];
    for (const p of people) {
        const net = paid[p.id] - share[p.id];
        if (net > 0) creditors.push({ id: p.id, amount: net });
        else if (net < 0) debtors.push({ id: p.id, amount: -net });
    }
    creditors.sort((a, b) => b.amount - a.amount);
    debtors.sort((a, b) => b.amount - a.amount);

    const transfers = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
        const amount = Math.min(debtors[i].amount, creditors[j].amount);
        transfers.push({
            from: debtors[i].id,
            fromName: name[debtors[i].id],
            to: creditors[j].id,
            toName: name[creditors[j].id],
            amount: toRupees(amount),
        });
        debtors[i].amount -= amount;
        creditors[j].amount -= amount;
        if (debtors[i].amount === 0) i += 1;
        if (creditors[j].amount === 0) j += 1;
    }
    return transfers;
}
