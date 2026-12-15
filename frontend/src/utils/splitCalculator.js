export { computeSplit, splitEvenly } from '../../../shared/splitCalculator.mjs';

/* ---------- shareable state in the URL hash ---------- */

const MAX_PEOPLE = 30;
const MAX_EXPENSES = 200;

export function rosterDifference(people, confirmed) {
    const saved = new Set(people.map(p => p.name));
    const current = new Set(confirmed.map(p => p.name));
    const missing = [...current].filter(name => !saved.has(name));
    const extra = [...saved].filter(name => !current.has(name));
    return missing.length || extra.length ? { missing, extra } : null;
}

/** Compact, index-based encoding so shared links stay short. */
export function encodeState(people, expenses) {
    const index = Object.fromEntries(people.map((p, i) => [p.id, i]));
    const compact = {
        p: people.map((p) => p.name),
        e: expenses.map((e) => [
            e.title,
            Number(e.amount) || 0,
            index[e.paidBy] ?? 0,
            (e.splitAmong || []).map((id) => index[id]).filter((i) => i !== undefined),
        ]),
    };
    const json = JSON.stringify(compact);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    bytes.forEach((b) => { binary += String.fromCharCode(b); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a shared link; returns null for anything malformed. */
export function decodeState(encoded) {
    try {
        const b64 = String(encoded).replace(/-/g, '+').replace(/_/g, '/');
        const binary = atob(b64 + '==='.slice((b64.length + 3) % 4));
        const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
        const data = JSON.parse(new TextDecoder().decode(bytes));
        if (!Array.isArray(data?.p) || !Array.isArray(data?.e)) return null;

        const people = data.p.slice(0, MAX_PEOPLE).map((n, i) => ({
            id: `p${i}`,
            name: String(n).slice(0, 40) || `Person ${i + 1}`,
        }));
        const expenses = data.e.slice(0, MAX_EXPENSES).map(([title, amount, payer, among], i) => ({
            id: `e${i}`,
            title: String(title ?? '').slice(0, 80),
            amount: Math.max(0, Math.min(Number(amount) || 0, 10000000)),
            paidBy: `p${Number(payer) || 0}`,
            splitAmong: Array.isArray(among)
                ? among.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < people.length).map((n) => `p${n}`)
                : [],
        })).filter((e) => people.some((p) => p.id === e.paidBy));

        return { people, expenses };
    } catch {
        return null;
    }
}
