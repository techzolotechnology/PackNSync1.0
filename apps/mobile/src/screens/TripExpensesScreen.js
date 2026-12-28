import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { io } from 'socket.io-client';
import { api } from '../api';
import { API_BASE_URL } from '../backendConfig';
import { AppButton, Chip, Field, Notice, ResponsiveGrid, SectionHeader, SkeletonList, Surface } from '../components/ui';
import { colors } from '../theme';
import { expenseCategories, expenseCategoryLabel, expenseMoney, expenseRequestId, settlementStatusLabel } from '../../../../shared/tripExpenses.mjs';
import { useTripExpenseLedger } from '../../../../shared/useTripExpenseLedger.mjs';

const blankExpense = { title: '', amount: '', category: 'OTHER' };

function TripPayment({ payment, me, busy, update }) {
    const [reference, setReference] = useState('');
    const [linkError, setLinkError] = useState('');
    const sender = payment.sender.id === me;
    const openUpi = async () => {
        setLinkError('');
        try {
            await Linking.openURL(payment.uri);
        } catch {
            setLinkError('No UPI app opened. Use the UPI ID shown here or scan the payment QR on the website.');
        }
    };
    return (
        <View style={styles.row}>
            <Text style={styles.strong}>{sender ? `To ${payment.recipient.name}` : `From ${payment.sender.name}`} · {expenseMoney(payment.amountMinor)}</Text>
            <Text style={styles.detail}>{settlementStatusLabel[payment.status]}{payment.reference ? ` · UPI ref. ${payment.reference}` : ''}</Text>
            {payment.uri && (
                <>
                    <Text style={styles.detail} selectable>Pay {expenseMoney(payment.amountMinor)} to {payment.upiId}.</Text>
                    <AppButton icon="open-outline" onPress={openUpi} disabled={busy}>Open UPI app</AppButton>
                    <Notice tone="error">{linkError}</Notice>
                    <Text style={styles.detail}>If you already paid, just enter the reference from your UPI app.</Text>
                    <Field label="12-DIGIT UPI REFERENCE" accessibilityLabel="12-digit UPI reference" keyboardType="number-pad" maxLength={12} value={reference} onChangeText={(value) => setReference(value.replace(/\D/g, ''))} />
                    <AppButton wrap disabled={busy || reference.length !== 12} onPress={() => update('submit', reference)}>Send payment reference</AppButton>
                    <AppButton wrap variant="ghost" disabled={busy} onPress={() => update('cancel')}>Cancel unpaid payment</AppButton>
                </>
            )}
            {!sender && payment.status === 'SUBMITTED' && (
                <>
                    <Text style={styles.detail}>Check the amount and reference against the payment received in your UPI app.</Text>
                    <AppButton disabled={busy} onPress={() => update('confirm')}>Confirm received</AppButton>
                    <AppButton wrap variant="ghost" disabled={busy} onPress={() => update('decline')}>Payment not received</AppButton>
                </>
            )}
        </View>
    );
}

export default function TripExpensesScreen({ trip, user, layout, onBack, registerRefresh }) {
    const { fontScale } = useWindowDimensions();
    const path = `/trips/${trip.id}/expenses`;
    const me = user.id;
    const load = useCallback(async () => (await api.get(`${path}/ledger`)).data, [path]);
    const subscribe = useCallback((refresh) => {
        const socket = io(API_BASE_URL.replace(/\/api$/, ''), {
            autoConnect: false,
            auth: (callback) => callback({ token: api.authorizationHeaders().Authorization?.slice(7) }),
            transports: ['websocket', 'polling'],
        });
        const changed = ({ tripId }) => { if (tripId === trip.id) refresh(); };
        let disposed = false;
        let lastAuthRetry = 0;
        socket.on('connect', refresh);
        socket.on('trip_expenses_changed', changed);
        socket.on('membership_update', changed);
        const renewAndReconnect = async () => {
            if (Date.now() - lastAuthRetry < 30000) return;
            lastAuthRetry = Date.now();
            try {
                await api.get(`${path}/ledger`);
                if (!disposed && !socket.connected) socket.connect();
            } catch { /* Existing auth flow handles the session. */ }
        };
        socket.on('connect_error', error => { if (error.message === 'Unauthenticated') void renewAndReconnect(); });
        socket.on('disconnect', reason => { if (reason === 'io server disconnect') void renewAndReconnect(); });
        socket.connect();
        const foreground = AppState.addEventListener('change', (state) => {
            if (state === 'active') {
                refresh();
                if (!socket.connected) socket.connect();
            }
        });
        return () => {
            disposed = true;
            foreground.remove();
            socket.removeAllListeners();
            socket.disconnect();
        };
    }, [path, trip.id]);
    const { ledger, loadError, refresh } = useTripExpenseLedger(load, subscribe);
    useEffect(() => registerRefresh?.(refresh), [registerRefresh, refresh]);

    const [form, setForm] = useState(blankExpense);
    const [selected, setSelected] = useState(null);
    const [upiInput, setUpiInput] = useState(null);
    const [partial, setPartial] = useState({});
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [failed, setFailed] = useState(false);
    const expenseAttempt = useRef(null);
    const run = async (operation, success, done) => {
        setBusy(true);
        setMessage('');
        try {
            await operation();
            done?.();
            setFailed(false);
            setMessage(success);
            await refresh();
        } catch (error) {
            setFailed(true);
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };
    const name = (id) => id === me ? 'You' : ledger?.names[id] || 'Trip member';
    const ids = ledger?.members.map(({ id }) => id) ?? [];
    const selectedIds = (selected ?? ids).filter((id) => ids.includes(id));
    const upiId = upiInput ?? ledger?.myUpiId ?? '';
    const addExpense = () => {
        const payload = { ...form, participantIds: selectedIds };
        const requestId = expenseRequestId(expenseAttempt, payload);
        run(() => api.post(path, { ...payload, requestId }), 'Expense added.', () => {
            expenseAttempt.current = null;
            setForm(blankExpense);
            setSelected(null);
        });
    };

    return (
        <View style={styles.screen}>
            <AppButton variant="ghost" icon="chevron-back" onPress={onBack}>My trips</AppButton>
            <SectionHeader title="Trip expenses" subtitle={trip.title} />
            <Notice tone="error">{loadError}</Notice>
            <Notice tone={failed ? 'error' : 'success'}>{message}</Notice>
            {!ledger && (loadError ? <AppButton onPress={refresh}>Retry</AppButton> : <Surface><SkeletonList rows={3} /></Surface>)}
            {ledger && (
                <>
                    <Surface>
                        <SectionHeader title="Balances and payments" />
                        {ledger.balances.filter(({ amountMinor }) => amountMinor !== 0).map(({ userId, currency, amountMinor }) => (
                            <View key={`${userId}/${currency}`} style={styles.inline}>
                                <Text style={styles.strong}>{name(userId)}</Text>
                                <Text style={styles.detail}>{amountMinor < 0 ? 'Owes' : 'Receives'} {expenseMoney(Math.abs(amountMinor), currency)}</Text>
                            </View>
                        ))}
                        {!ledger.dues.length && <Text style={styles.detail}>No outstanding payments.</Text>}
                        <Field label="YOUR UPI ID FOR THIS TRIP" accessibilityLabel="Your UPI ID for this trip" autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="name@bank" maxLength={121} value={upiId} onChangeText={setUpiInput} />
                        <AppButton variant="ghost" disabled={busy || upiInput === null} onPress={() => run(
                            () => api.put(`${path}/upi`, { upiId }), 'UPI details updated.', () => setUpiInput(null),
                        )}>Save UPI ID</AppButton>
                        {ledger.dues.map(({ senderId, recipientId, currency, amountMinor, pending, upiAvailable }) => {
                            const key = `${senderId}/${recipientId}/${currency}`;
                            return (
                                <View style={styles.row} key={key}>
                                    <Text style={styles.strong}>{name(senderId)} {senderId === me ? 'owe' : 'owes'} {recipientId === me ? 'you' : name(recipientId)} {expenseMoney(amountMinor, currency)}</Text>
                                    {pending && <Text style={styles.detail}>A payment is in progress.</Text>}
                                    {senderId === me && !pending && (upiAvailable ? (
                                        <>
                                            <Field label="AMOUNT TO PAY (₹)" accessibilityLabel="Amount to pay" keyboardType="decimal-pad" placeholder={(amountMinor / 100).toFixed(2)} value={partial[key] ?? ''} onChangeText={(value) => setPartial({ ...partial, [key]: value })} />
                                            <AppButton wrap icon="card-outline" disabled={busy} onPress={() => run(
                                                () => api.post(`${path}/settlements`, { recipientId, amount: partial[key] || undefined }), 'Payment details are ready below.',
                                            )}>Prepare UPI payment</AppButton>
                                        </>
                                    ) : <Text style={styles.detail}>{currency === 'INR' ? 'The recipient must be an active member with a UPI ID saved.' : 'UPI settlement is available for INR balances.'}</Text>)}
                                </View>
                            );
                        })}
                        {ledger.payments.map((payment) => (
                            <TripPayment key={payment.id} payment={payment} me={me} busy={busy} update={(action, reference) => run(
                                () => api.patch(`${path}/settlements/${payment.id}`, { action, reference }), 'Payment status updated.',
                            )} />
                        ))}
                    </Surface>
                    <Surface>
                        <SectionHeader title="Add an expense" />
                        <ResponsiveGrid columns={fontScale > 1.2 ? 1 : layout.formColumns} gap={12}>
                            <Field label="EXPENSE NAME" accessibilityLabel="Expense name" maxLength={120} value={form.title} onChangeText={(title) => setForm({ ...form, title })} placeholder="Fuel stop or hotel stay" />
                            <Field label="AMOUNT (₹)" accessibilityLabel="Expense amount" keyboardType="decimal-pad" value={form.amount} onChangeText={(amount) => setForm({ ...form, amount })} />
                        </ResponsiveGrid>
                        <Text style={styles.strong}>Category</Text>
                        <View style={styles.chips}>
                            {expenseCategories.map(([id, label]) => <Chip key={id} label={label} style={styles.chip} active={form.category === id} onPress={() => setForm({ ...form, category: id })} />)}
                        </View>
                        <Text style={styles.strong}>Split equally with</Text>
                        <View style={styles.chips}>
                            {ids.map((id) => <Chip key={id} label={name(id)} style={styles.chip} active={selectedIds.includes(id)} onPress={() =>
                                setSelected(selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id])
                            } />)}
                        </View>
                        <AppButton wrap icon="add-circle-outline" disabled={busy || !form.title.trim() || !form.amount || !selectedIds.length} onPress={addExpense}>Add expense as payer</AppButton>
                    </Surface>
                    <Surface>
                        <SectionHeader title="Expense history" />
                        {!ledger.expenses.length && <Text style={styles.detail}>No shared expenses yet.</Text>}
                        {ledger.expenses.map((expense) => (
                            <View style={styles.row} key={expense.id}>
                                <Text style={styles.strong}>{expense.title} · {expenseMoney(Math.round(expense.amount * 100), expense.currency)}</Text>
                                <Text style={styles.detail}>{expenseCategoryLabel(expense.category)} · Paid by {name(expense.payerId)}</Text>
                                {ledger.reviewExpenseIds.includes(expense.id) ? (
                                    <Text style={styles.detail}>Excluded from balances because the saved shares don’t match.</Text>
                                ) : expense.shares.map((share) => <Text key={share.id} style={styles.detail}>{name(share.userId)} · {expenseMoney(Math.round(share.amount * 100), expense.currency)}</Text>)}
                                {(expense.payerId === me || trip.organizerId === me || user.role === 'ADMIN') && (
                                    <AppButton variant="ghost" disabled={busy} onPress={() => Alert.alert(
                                        'Delete expense?', 'Trip balances will update for everyone.',
                                        [
                                            { text: 'Keep expense', style: 'cancel' },
                                            { text: 'Delete', style: 'destructive', onPress: () => run(() => api.delete(`${path}/${expense.id}`), 'Expense deleted.') },
                                        ],
                                    )}>Delete expense</AppButton>
                                )}
                            </View>
                        ))}
                    </Surface>
                </>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { gap: 14, minWidth: 0 },
    row: { gap: 8, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    strong: { color: colors.navy, fontSize: 15, fontWeight: '800', flexShrink: 1 },
    detail: { color: colors.muted, fontSize: 14, flexShrink: 1 },
    inline: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginVertical: 8, minWidth: 0 },
    chip: { minHeight: 44, maxWidth: '100%' },
});
