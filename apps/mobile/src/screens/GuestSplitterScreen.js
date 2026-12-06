import { useMemo, useState } from 'react';
import { Keyboard, Platform, Share, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { rupees } from '../api';
import { colors } from '../theme';
import {
  AppButton, Field, Icon, IconButton, Notice, PressableScale, ResponsiveGrid,
  SectionHeader, SegmentedControl, Surface,
} from '../components/ui';
import {
  computeQuickSplit, computeSplit, MAX_SPLIT_EXPENSES, MAX_SPLIT_PEOPLE, parseSplitAmount,
} from '../../../../shared/splitCalculator.mjs';

const modes = [
  { key: 'quick', label: 'Quick split' },
  { key: 'group', label: 'Trip expenses' },
];
const emptyDraft = { mode: 'quick', amount: '', count: '2', people: [], expenses: [], nextId: 1 };
const emptyExpense = { title: '', amount: '', payer: null, participants: null };
const money = (paise) => rupees(paise / 100);

function Choices({ people, selected, onSelect, multiple = false }) {
  return (
    <View style={styles.choices}>
      {people.map(({ id, name }) => {
        const active = selected.includes(id);
        return (
          <PressableScale key={id} onPress={() => onSelect(id)} accessibilityRole={multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: active }} style={[styles.choice, active && styles.choiceActive]}>
            <Icon name={active ? 'checkmark-circle' : 'ellipse-outline'} size={16} color={active ? colors.blueDark : colors.muted} />
            <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{name}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

export default function GuestSplitterScreen({ layout, splitDraft, setSplitDraft, goBack, setTab }) {
  const draft = splitDraft ?? emptyDraft;
  const { mode, amount, count, people, expenses } = draft;
  const { fontScale } = useWindowDimensions();
  const wide = layout.formColumns === 2 && fontScale <= 1.25;
  const horizontalHero = layout.width >= 360 && fontScale <= 1.25;
  const [nameInput, setNameInput] = useState('');
  const [expense, setExpense] = useState(emptyExpense);
  const [notice, setNotice] = useState(null);
  const split = useMemo(() => computeSplit(people, expenses), [people, expenses]);
  const quick = computeQuickSplit(amount, count);
  const update = (fields) => setSplitDraft((current) => ({ ...(current ?? emptyDraft), ...fields }));
  const error = (message, area) => setNotice({ message, area, tone: 'error' });
  const noticeIn = (area) => notice?.area === area ? <Notice tone={notice.tone}>{notice.message}</Notice> : null;
  const changeCount = (step) => {
    const next = Math.min(MAX_SPLIT_PEOPLE, Math.max(2, (Number(count) || 2) + step));
    update({ count: String(next) });
  };
  const ids = people.map(({ id }) => id);
  const payer = ids.includes(expense.payer) ? expense.payer : ids[0];
  const participants = expense.participants?.filter((id) => ids.includes(id)) ?? ids;
  const nameOf = (id) => people.find((person) => person.id === id)?.name;

  const addPerson = () => {
    if (people.length >= MAX_SPLIT_PEOPLE) return error(`Add up to ${MAX_SPLIT_PEOPLE} people.`, 'people');
    const name = nameInput.trim() || `Person ${draft.nextId}`;
    if (people.some((person) => person.name.toLowerCase() === name.toLowerCase())) return error('Choose a different nickname.', 'people');
    setSplitDraft((current) => {
      const previous = current ?? emptyDraft;
      return { ...previous, nextId: previous.nextId + 1, people: [...previous.people, { id: `p${previous.nextId}`, name }] };
    });
    setNameInput('');
    setNotice(null);
    Keyboard.dismiss();
  };

  const removePerson = (id) => {
    if (expenses.some((item) => item.paidBy === id || item.splitAmong.includes(id))) {
      return error('Remove this person’s expenses before removing them.', 'people');
    }
    update({ people: people.filter((person) => person.id !== id) });
    setNotice(null);
  };

  const addExpense = () => {
    if (expenses.length >= MAX_SPLIT_EXPENSES) return error(`Add up to ${MAX_SPLIT_EXPENSES} expenses.`, 'expense');
    const paise = parseSplitAmount(expense.amount);
    if (!expense.title.trim()) return error('Enter an expense name.', 'expense');
    if (!paise) return error('Enter an amount greater than ₹0 with up to two decimal places.', 'expense');
    if (!payer || !participants.length) return error('Choose a payer and at least one person to split with.', 'expense');
    if (paise < participants.length) return error('Enter at least ₹0.01 for each person in this expense.', 'expense');
    setSplitDraft((current) => {
      const previous = current ?? emptyDraft;
      return {
        ...previous,
        nextId: previous.nextId + 1,
        expenses: [...previous.expenses, {
          id: `e${previous.nextId}`, title: expense.title.trim(), amount: paise / 100, paidBy: payer, splitAmong: participants,
        }],
      };
    });
    setExpense({ ...emptyExpense, payer });
    setNotice(null);
    Keyboard.dismiss();
  };

  const share = async (message) => {
    setNotice(null);
    try {
      if (Platform.OS !== 'web') await Share.share({ message });
      else if (navigator.canShare?.({ text: message })) await navigator.share({ text: message });
      else {
        await navigator.clipboard.writeText(message);
        setNotice({ message: 'Split copied. Paste it into your group chat.', area: 'share', tone: 'success' });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') error('Could not share this split. Please try again.', 'share');
    }
  };

  const quickError = amount && count && !quick ? 'Enter a valid total and 2–30 people. Each person needs at least ₹0.01.' : '';
  const quickAmounts = quick && (quick.extra
    ? `${quick.extra} × ${money(quick.share + 1)} · ${quick.count - quick.extra} × ${money(quick.share)}`
    : `${money(quick.share)} each`);

  return (
    <View style={styles.page}>
      <View style={styles.back}>
        <AppButton compact variant="ghost" icon="chevron-back" style={styles.backButton} onPress={() => { if (!goBack()) setTab('Home'); }}>Back</AppButton>
      </View>
      <Surface style={[styles.hero, horizontalHero && styles.heroWide]}>
        <View style={styles.heroText}>
          <Text accessibilityRole="header" style={styles.title}>Split expenses</Text>
          <Text style={styles.heroBody}>Split a bill on the spot or work out who owes whom after a trip.</Text>
          <View style={styles.guestTag}><Icon name="shield-checkmark-outline" size={16} color={colors.blueDark} /><Text style={styles.guestText}>No sign-in needed</Text></View>
        </View>
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.illustration}>
          <View style={styles.receiptShadow} />
          <View style={styles.receipt}><Icon name="receipt" size={39} color={colors.blueDark} /></View>
          <View style={styles.coin}><Text style={styles.coinText}>₹</Text></View>
        </View>
      </Surface>
      <SegmentedControl options={modes} value={mode} onChange={(next) => { update({ mode: next }); setNotice(null); }} />

      {mode === 'quick' ? (
        <ResponsiveGrid columns={wide ? 2 : 1} gap={14}>
          <Surface style={styles.panel}>
            <SectionHeader title="Bill details" />
            <Field label="TOTAL AMOUNT (₹)" accessibilityLabel="Total amount in rupees" placeholder="0.00" keyboardType="decimal-pad"
              value={amount} maxLength={11} onChangeText={(value) => update({ amount: value })} />
            <Text style={styles.label}>People</Text>
            <View style={styles.stepper}>
              <IconButton icon="remove" label="Decrease people" disabled={Number(count) <= 2} size={44} onPress={() => changeCount(-1)} />
              <Field accessibilityLabel="Number of people" placeholder="2" keyboardType="number-pad" containerStyle={styles.countField}
                value={count} maxLength={2} onChangeText={(value) => update({ count: value.replace(/\D/g, '') })} />
              <IconButton icon="add" label="Increase people" disabled={Number(count) >= MAX_SPLIT_PEOPLE} size={44} onPress={() => changeCount(1)} />
            </View>
            {quickError ? <Text accessibilityLiveRegion="polite" style={styles.errorText}>{quickError}</Text> : null}
          </Surface>
          <Surface style={[styles.panel, styles.result]}>
            <SectionHeader title="Your split" />
            {quick ? (
              <>
                <Text accessibilityLiveRegion="polite" style={styles.total}>{quickAmounts}</Text>
                <Text style={styles.detail}>{money(quick.total)} across {quick.count} people.{quick.extra ? ' The extra paise are included.' : ''}</Text>
                <AppButton icon="share-social-outline" onPress={() => share(`Bill split · ${money(quick.total)} for ${quick.count} people\n${quickAmounts}`)}>Share split</AppButton>
              </>
            ) : <Text style={styles.detail}>Add a bill amount and the number of people to see each share.</Text>}
            {noticeIn('share')}
          </Surface>
        </ResponsiveGrid>
      ) : (
        <ResponsiveGrid columns={wide ? 2 : 1} gap={14}>
          <View style={styles.stack}>
            <Surface style={styles.panel}>
              <SectionHeader title="People" subtitle="Add everyone who shared the trip costs." />
              <Field label="NICKNAME (OPTIONAL)" placeholder="e.g. Asha" accessibilityLabel="Nickname" value={nameInput}
                maxLength={40} onChangeText={setNameInput} returnKeyType="done" onSubmitEditing={addPerson} />
              <AppButton variant="ghost" icon="person-add-outline" disabled={people.length >= MAX_SPLIT_PEOPLE} onPress={addPerson}>Add person</AppButton>
              {people.map(({ id, name }) => (
                <View key={id} style={styles.row}>
                  <Text style={styles.rowTitle}>{name}</Text>
                  <IconButton icon="close" label={`Remove ${name}`} size={44} onPress={() => removePerson(id)} />
                </View>
              ))}
              {noticeIn('people')}
            </Surface>
            {people.length >= 2 && (
              <Surface style={styles.panel}>
                <SectionHeader title="Add an expense" />
                <Field label="EXPENSE NAME" accessibilityLabel="Expense name" placeholder="Fuel, self-drive rental or stay" maxLength={80}
                  value={expense.title} onChangeText={(title) => setExpense({ ...expense, title })} />
                <Field label="AMOUNT (₹)" accessibilityLabel="Expense amount" placeholder="0.00" keyboardType="decimal-pad"
                  maxLength={11} value={expense.amount} onChangeText={(amount) => setExpense({ ...expense, amount })} />
                <Text style={styles.label}>Paid by</Text>
                <Choices people={people} selected={[payer]} onSelect={(payer) => setExpense({ ...expense, payer })} />
                <Text style={styles.label}>Split with</Text>
                <Choices people={people} selected={participants} multiple onSelect={(id) => setExpense({
                  ...expense, participants: participants.includes(id) ? participants.filter((value) => value !== id) : [...participants, id],
                })} />
                <AppButton icon="add-circle-outline" disabled={!participants.length || expenses.length >= MAX_SPLIT_EXPENSES} onPress={addExpense}>Add expense</AppButton>
                {noticeIn('expense')}
              </Surface>
            )}
          </View>
          <View style={styles.stack}>
            <Surface style={[styles.panel, styles.result]}>
              <SectionHeader title="Who pays whom" />
              {expenses.length ? (
                <>
                  <Text style={styles.total}>{rupees(split.total)}</Text>
                  <Text style={styles.detail}>Total spent</Text>
                  {split.settlements.length ? split.settlements.map(({ from, fromName, to, toName, amount }) => (
                    <View key={`${from}/${to}`} style={styles.row}>
                      <Text style={styles.rowTitle}>{fromName} pays {toName}</Text>
                      <Text style={styles.rowAmount}>{rupees(amount)}</Text>
                    </View>
                  )) : <Text style={styles.detail}>Everyone is settled up.</Text>}
                  <AppButton icon="share-social-outline" onPress={() => share([
                    `Trip expense split · ${rupees(split.total)} total`,
                    ...(split.settlements.length ? split.settlements.map((item) => `${item.fromName} pays ${item.toName} ${rupees(item.amount)}`) : ['Everyone is settled up.']),
                  ].join('\n'))}>Share split</AppButton>
                </>
              ) : <Text style={styles.detail}>Add at least two people and an expense to see the suggested repayments.</Text>}
              {noticeIn('share')}
            </Surface>
            {!!expenses.length && (
              <Surface style={styles.panel}>
                <SectionHeader title="Expense history" />
                {expenses.map((item) => (
                  <View key={item.id} style={styles.row}>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowTitle}>{item.title} · {rupees(item.amount)}</Text>
                      <Text style={styles.detail}>Paid by {nameOf(item.paidBy)} · {item.splitAmong.length} {item.splitAmong.length === 1 ? 'person' : 'people'}</Text>
                    </View>
                    <IconButton icon="trash-outline" label={`Remove expense ${item.title}`} size={44}
                      onPress={() => { update({ expenses: expenses.filter(({ id }) => item.id !== id) }); setNotice(null); }} />
                  </View>
                ))}
              </Surface>
            )}
          </View>
        </ResponsiveGrid>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 14, minWidth: 0 },
  back: { alignSelf: 'flex-start' },
  backButton: { minHeight: 44 },
  hero: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder, alignItems: 'flex-start', gap: 10 },
  heroWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroText: { flexShrink: 1, minWidth: 0, gap: 8 },
  title: { fontSize: 30, fontWeight: '900', color: colors.navy, letterSpacing: -0.7 },
  heroBody: { fontSize: 15, color: colors.navySoft },
  guestTag: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 14, backgroundColor: colors.white },
  guestText: { color: colors.blueDark, fontWeight: '800', fontSize: 12, flexShrink: 1 },
  illustration: { width: 80, height: 65, alignSelf: 'flex-end', marginTop: 2 },
  receiptShadow: { position: 'absolute', top: 9, left: 12, width: 49, height: 52, borderRadius: 13, backgroundColor: '#80bafb', transform: [{ rotate: '-14deg' }] },
  receipt: { position: 'absolute', top: 4, left: 8, width: 50, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#f3faff', transform: [{ rotate: '-14deg' }] },
  coin: { position: 'absolute', right: 3, bottom: 1, width: 35, height: 35, borderWidth: 2, borderColor: '#ffe6a7', alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#ffcb56', elevation: 3, shadowColor: colors.goldText, shadowOpacity: 0.35, shadowOffset: { width: 1, height: 3 }, shadowRadius: 4 },
  coinText: { fontSize: 20, fontWeight: '900', color: colors.navy },
  stack: { gap: 14, minWidth: 0 },
  panel: { minWidth: 0, gap: 8 },
  result: { backgroundColor: colors.successPale, borderColor: '#a5d8c1' },
  total: { color: colors.navy, fontWeight: '900', fontSize: 24, flexShrink: 1 },
  detail: { color: colors.navySoft, fontSize: 14, flexShrink: 1 },
  label: { color: colors.navy, fontWeight: '800', fontSize: 14 },
  errorText: { color: colors.danger, fontSize: 14 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  countField: { flex: 1, minWidth: 0, marginBottom: 0 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderTopWidth: 1, borderColor: colors.border, paddingVertical: 6 },
  rowCopy: { flex: 1, flexBasis: 150, minWidth: 0 },
  rowTitle: { color: colors.navy, fontWeight: '700', fontSize: 15, flexShrink: 1 },
  rowAmount: { color: colors.success, fontWeight: '800', fontSize: 15, flexShrink: 1 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 5 },
  choice: { minHeight: 44, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: colors.border },
  choiceActive: { backgroundColor: colors.blueSoft, borderColor: colors.blueBorder },
  choiceText: { color: colors.navySoft, flexShrink: 1, fontSize: 14, fontWeight: '700' },
  choiceTextActive: { color: colors.blueDark },
});
