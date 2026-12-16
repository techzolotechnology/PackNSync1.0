import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import toast from 'react-hot-toast';
import { expensesApi } from '../api/index.js';
import { getTripSocket } from '../utils/tripSocket.js';
import { expenseCategories, expenseCategoryLabel, expenseMoney, expenseRequestId, settlementStatusLabel } from '../../../shared/tripExpenses.mjs';
import { useTripExpenseLedger } from '../../../shared/useTripExpenseLedger.mjs';
import './TripExpenses.css';

const blankExpense = { title: '', amount: '', category: 'OTHER' };

function Payment({ payment, me, busy, update }) {
    const [reference, setReference] = useState('');
    const qr = useMemo(() => {
        if (!payment.uri) return null;
        const code = qrcode(0, 'M');
        code.addData(payment.uri);
        code.make();
        return code.createDataURL(4, 12);
    }, [payment.uri]);
    const sending = payment.sender.id === me;
    return (
        <article className="trip-expense-row">
            <strong>{sending ? `To ${payment.recipient.name}` : `From ${payment.sender.name}`} · {expenseMoney(payment.amountMinor)}</strong>
            <span>{settlementStatusLabel[payment.status]}{payment.reference && ` · UPI ref. ${payment.reference}`}</span>
            {payment.uri && (
                <>
                    <div className="trip-expense-actions">
                        <a className="btn btn-primary" href={payment.uri}>Open UPI app</a>
                        <details>
                            <summary>Show payment QR</summary>
                            <img src={qr} alt={`UPI QR for ${expenseMoney(payment.amountMinor)} to ${payment.recipient.name}`} />
                        </details>
                    </div>
                    <span>Pay {expenseMoney(payment.amountMinor)} to {payment.upiId}. If you already paid, just enter the reference from your UPI app.</span>
                    <form className="trip-expense-actions" onSubmit={(event) => { event.preventDefault(); update('submit', reference); }}>
                        <label>
                            UPI reference
                            <input inputMode="numeric" pattern="[0-9]{12}" maxLength={12} value={reference} onChange={(event) => setReference(event.target.value.replace(/\D/g, ''))} required />
                        </label>
                        <button className="btn btn-primary" disabled={busy}>Send payment reference</button>
                        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => update('cancel')}>Cancel unpaid payment</button>
                    </form>
                </>
            )}
            {!sending && payment.status === 'SUBMITTED' && (
                <>
                    <span>Check that the amount and reference match a payment received in your UPI app.</span>
                    <div className="trip-expense-actions">
                        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => update('confirm')}>Confirm received</button>
                        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => update('decline')}>Payment not received</button>
                    </div>
                </>
            )}
        </article>
    );
}

export default function TripExpenses({ tripId, user, isOrganizer }) {
    const me = user.id;
    const load = useCallback(async () => (await expensesApi.getLedger(tripId)).data.data, [tripId]);
    const subscribe = useCallback((refresh) => {
        const socket = getTripSocket(me);
        const changed = (event) => { if (event.tripId === tripId) refresh(); };
        socket.on('trip_expenses_changed', changed);
        socket.on('membership_update', changed);
        socket.on('connect', refresh);
        window.addEventListener('focus', refresh);
        return () => {
            socket.off('trip_expenses_changed', changed);
            socket.off('membership_update', changed);
            socket.off('connect', refresh);
            window.removeEventListener('focus', refresh);
        };
    }, [me, tripId]);
    const { ledger, loadError, refresh } = useTripExpenseLedger(load, subscribe);
    const [form, setForm] = useState(blankExpense);
    const [selected, setSelected] = useState(null);
    const [upiInput, setUpiInput] = useState(null);
    const [partial, setPartial] = useState({});
    const [busy, setBusy] = useState(false);
    const [activePayment, setActivePayment] = useState(null);
    const expenseAttempt = useRef(null);
    useEffect(() => {
        const payment = activePayment && document.getElementById(`trip-payment-${activePayment}`);
        if (payment) {
            payment.scrollIntoView({ block: 'nearest' });
            setActivePayment(null);
        }
    }, [activePayment, ledger]);

    const run = async (operation, done) => {
        setBusy(true);
        try {
            const result = await operation();
            done?.(result);
            await refresh();
        } catch (error) {
            toast.error(error.response?.data?.message || error.message || 'Unable to update trip expenses.');
        } finally {
            setBusy(false);
        }
    };
    if (!ledger) return loadError ? <div role="alert">{loadError} <button className="btn btn-ghost" onClick={refresh}>Retry</button></div> : <p role="status">Loading trip expenses…</p>;

    const ids = ledger.members.map(({ id }) => id);
    const selectedIds = (selected ?? ids).filter((id) => ids.includes(id));
    const upiId = upiInput ?? ledger.myUpiId;
    const name = (id) => id === me ? 'You' : ledger.names[id] || 'Trip member';
    const addExpense = (event) => {
        event.preventDefault();
        const payload = { ...form, participantIds: selectedIds };
        const requestId = expenseRequestId(expenseAttempt, payload);
        run(() => expensesApi.create(tripId, { ...payload, requestId }), () => {
            expenseAttempt.current = null;
            setForm(blankExpense);
            setSelected(null);
            toast.success('Expense added');
        });
    };

    return (
        <div className="trip-expenses">
            {loadError && <p role="alert">{loadError} <button className="btn btn-ghost" onClick={refresh}>Retry</button></p>}
            <section className="trip-expense-panel card">
                <h3>Balances and payments</h3>
                {ledger.balances.filter(({ amountMinor }) => amountMinor !== 0).length === 0
                    ? <p>No outstanding net balances.</p>
                    : <ul className="trip-expense-balances">
                        {ledger.balances.filter(({ amountMinor }) => amountMinor !== 0).map(({ userId, currency, amountMinor }) => (
                            <li key={`${userId}/${currency}`}><span>{name(userId)}</span><strong>{amountMinor < 0 ? 'Owes' : 'Receives'} {expenseMoney(Math.abs(amountMinor), currency)}</strong></li>
                        ))}
                    </ul>}
                <form className="trip-expense-actions" onSubmit={(event) => {
                    event.preventDefault();
                    run(() => expensesApi.saveUpiId(tripId, upiId), () => { setUpiInput(null); toast.success('UPI details updated'); });
                }}>
                    <label>Your UPI ID for this trip<input placeholder="name@bank" maxLength={121} value={upiId} onChange={(event) => setUpiInput(event.target.value)} /></label>
                    <button className="btn btn-ghost" disabled={busy || upiInput === null}>Save UPI ID</button>
                </form>
                {ledger.dues.map((due) => {
                    const { senderId, recipientId, currency, amountMinor, pending, upiAvailable } = due;
                    const key = `${senderId}/${recipientId}/${currency}`;
                    return (
                        <article key={key} className="trip-expense-row">
                            <strong>{name(senderId)} {senderId === me ? 'owe' : 'owes'} {name(recipientId) === 'You' ? 'you' : name(recipientId)} {expenseMoney(amountMinor, currency)}</strong>
                            {pending && <span>A payment is in progress.</span>}
                            {senderId === me && !pending && (upiAvailable ? (
                                <form className="trip-expense-actions" onSubmit={(event) => {
                                    event.preventDefault();
                                    run(() => expensesApi.startSettlement(tripId, recipientId, partial[key] || undefined), (result) => setActivePayment(result.data.data.id));
                                }}>
                                    <label>Amount to pay (₹)<input type="number" min="0.01" step="0.01" max={amountMinor / 100} placeholder={(amountMinor / 100).toFixed(2)} value={partial[key] ?? ''} onChange={(event) => setPartial({ ...partial, [key]: event.target.value })} /></label>
                                    <button className="btn btn-primary" disabled={busy}>Prepare UPI payment</button>
                                </form>
                            ) : <span>{currency === 'INR' ? 'The recipient must be an active member with a UPI ID saved.' : 'UPI settlement is available for INR balances.'}</span>)}
                        </article>
                    );
                })}
                {ledger.payments.map((payment) => (
                    <div key={payment.id} id={`trip-payment-${payment.id}`}>
                        <Payment payment={payment} me={me} busy={busy} update={(action, reference) => run(() => expensesApi.updateSettlement(tripId, payment.id, action, reference))} />
                    </div>
                ))}
            </section>
            <section className="trip-expense-panel card">
                <h3>Add an expense</h3>
                <form onSubmit={addExpense} className="trip-expense-entry">
                    <div className="trip-expense-fields">
                        <label>Expense name<input required maxLength={120} placeholder="Fuel stop or hotel stay" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
                        <label>Amount (₹)<input required type="number" min="0.01" step="0.01" max="21474836.47" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
                        <label>Category<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                            {expenseCategories.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                        </select></label>
                    </div>
                    <fieldset className="trip-expense-people">
                        <legend>Split equally with</legend>
                        {ledger.members.map(({ id }) => <label key={id}>
                            <input type="checkbox" checked={selectedIds.includes(id)} onChange={(event) =>
                                setSelected(event.target.checked ? [...selectedIds, id] : selectedIds.filter((item) => item !== id))
                            } />
                            {name(id)}
                        </label>)}
                    </fieldset>
                    <button className="btn btn-primary" disabled={busy || !selectedIds.length}>Add expense as payer</button>
                </form>
            </section>
            <section className="trip-expense-panel card">
                <h3>Expense history</h3>
                {ledger.expenses.length === 0 && <p>No shared expenses yet.</p>}
                {ledger.expenses.map((expense) => (
                    <article key={expense.id} className="trip-expense-row">
                        <div className="trip-expense-actions">
                            <strong>{expense.title} · {expenseMoney(Math.round(expense.amount * 100), expense.currency)}</strong>
                            {(expense.payerId === me || isOrganizer || user.role === 'ADMIN') && (
                                <button className="btn btn-ghost" disabled={busy} onClick={() => {
                                    if (window.confirm(`Delete “${expense.title}” and update the balances?`)) run(() => expensesApi.delete(tripId, expense.id));
                                }}>Delete</button>
                            )}
                        </div>
                        <span>{expenseCategoryLabel(expense.category)} · Paid by {name(expense.payerId)} · {new Date(expense.date).toLocaleDateString('en-IN')}</span>
                        {ledger.reviewExpenseIds.includes(expense.id)
                            ? <span>Excluded from balances because the saved shares don’t match. Review and re-enter this expense.</span>
                            : <details><summary>View shares</summary>
                                <ul>{expense.shares.map((share) => <li key={share.id}>{name(share.userId)} · {expenseMoney(Math.round(share.amount * 100), expense.currency)}</li>)}</ul>
                            </details>}
                    </article>
                ))}
            </section>
        </div>
    );
}
