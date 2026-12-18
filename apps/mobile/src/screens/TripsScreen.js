import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Linking, Share, StyleSheet, Text, View } from 'react-native';

import { api, rupees } from '../api';
import { WEBSITE_URL } from '../backendConfig';
import { colors } from '../theme';
import { AppButton, DateStepper, EmptyState, Field, Icon, Notice, PageIntro, Pill, ResponsiveGrid, SectionHeader, SegmentedControl, SkeletonList, Surface, ToggleRow } from '../components/ui';
import { isValidDateRange, shortDate, today, tomorrow } from '../utils/dates';
import { errorFeedback, successFeedback } from '../utils/haptics';
import { trackAppEvent } from '../utils/growthAnalytics';
import TripExpensesScreen from './TripExpensesScreen';

const defaultForm = {
  title: '',
  destination: '',
  startDate: today,
  endDate: tomorrow,
  maxParticipants: '6',
  budgetEstimate: '',
  meetingPoint: '',
  description: '',
  isPublic: true,
};

const MODES = [
  { key: 'discover', label: 'Discover', icon: 'compass-outline' },
  { key: 'mine', label: 'My trips', icon: 'briefcase-outline' },
  { key: 'create', label: 'Create trip', icon: 'add-circle-outline' },
];

function Meta({ icon, children }) {
  return (
    <View style={styles.metaRow}>
      <Icon name={icon} size={14} color={colors.subtle} />
      <Text style={styles.metaText}>{children}</Text>
    </View>
  );
}

export default function TripsScreen({ user, setTab, layout, registerRefresh, sharedTripLink, clearSharedTripLink }) {
  const [mode, setMode] = useState('discover');
  const [form, setForm] = useState(defaultForm);
  const [trips, setTrips] = useState([]);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState('gold');
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [readinessTripId, setReadinessTripId] = useState(null);
  const [readiness, setReadiness] = useState(null);
  const [budgetCeiling, setBudgetCeiling] = useState('');
  const [readinessBusy, setReadinessBusy] = useState(false);
  const [pendingJoinIds, setPendingJoinIds] = useState(() => new Set());
  const [myTrips, setMyTrips] = useState([]);
  const [myTripsPage, setMyTripsPage] = useState(1);
  const [myTripsMore, setMyTripsMore] = useState(false);
  const [loadingMine, setLoadingMine] = useState(false);
  const [expenseTrip, setExpenseTrip] = useState(null);
  const [linkedTrip, setLinkedTrip] = useState(null);
  const [loadingLinkedTrip, setLoadingLinkedTrip] = useState(false);

  const say = (text, nextTone = 'gold') => { setMessage(text); setTone(nextTone); };

  const loadTrips = useCallback(async () => {
    try {
      const response = await api.get('/trips', { status: 'OPEN', limit: 8 });
      setTrips(response.data || []);
      const approved = new Set((response.data || []).filter(trip => trip.canCheckBudget).map(trip => trip.id));
      setPendingJoinIds(current => new Set([...current].filter(id => !approved.has(id))));
    } catch (error) {
      say(error.message, 'error');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { loadTrips(); }, [loadTrips]);
  useEffect(() => {
    if (!sharedTripLink?.tripId) {
      setLoadingLinkedTrip(false);
      setLinkedTrip(null);
      return;
    }
    let active = true;
    setExpenseTrip(null);
    setLinkedTrip(null);
    setMessage('');
    setMode('discover');
    setLoadingLinkedTrip(true);
    api.get(`/trips/${encodeURIComponent(sharedTripLink.tripId)}`, sharedTripLink.inviteCode ? { invite: sharedTripLink.inviteCode } : undefined)
      .then((response) => { if (active) setLinkedTrip({ ...response.data, inviteCode: sharedTripLink.inviteCode }); })
      .catch((error) => { if (active) say(error.message || 'This trip link is unavailable.', 'error'); })
      .finally(() => { if (active) setLoadingLinkedTrip(false); });
    return () => { active = false; };
  }, [sharedTripLink]);
  const loadMyTrips = useCallback(async (page = 1) => {
    setLoadingMine(true);
    try {
      const response = await api.get('/trips/mine', { page, limit: 12 });
      const items = response.data || [];
      setMyTrips((current) => page === 1 ? items : [...current, ...items.filter((trip) => !current.some(({ id }) => id === trip.id))]);
      setMyTripsPage(page);
      setMyTripsMore(page < (response.pagination?.pages || 1));
    } catch (error) {
      say(error.message, 'error');
    } finally {
      setLoadingMine(false);
    }
  }, []);
  useEffect(() => {
    if (mode === 'mine' && user) loadMyTrips();
  }, [mode, user, loadMyTrips]);
  useEffect(() => {
    if (!expenseTrip && mode !== 'create') {
      return registerRefresh?.(mode === 'mine' && user ? loadMyTrips : loadTrips);
    }
  }, [registerRefresh, loadMyTrips, loadTrips, mode, user, expenseTrip]);
  const closeExpenses = useCallback(() => {
    setExpenseTrip(null);
    setTab('Trips');
  }, [setTab]);
  useEffect(() => {
    if (!expenseTrip) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { closeExpenses(); return true; });
    return () => back.remove();
  }, [expenseTrip, closeExpenses]);

  const changeMode = (next) => {
    say('');
    setMode(next);
    setTab('Trips');
  };

  const updateForm = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const changeStart = (next) => setForm((current) => ({
    ...current,
    startDate: next,
    endDate: current.endDate < next ? next : current.endDate,
  }));

  const isMine = (trip) => Boolean(user && trip.organizerId === user.id);

  const openReadiness = async (trip) => {
    if (!user) { setTab('Account'); return; }
    setReadinessTripId(trip.id);
    setReadiness(null);
    setReadinessBusy(true);
    try {
      const response = await api.get(`/trips/${trip.id}/budget-readiness`);
      setReadiness(response.data);
      setBudgetCeiling(response.data?.yourBudgetCeiling == null ? '' : String(response.data.yourBudgetCeiling));
      trackAppEvent('budget_readiness_opened', 'Trips');
      say('');
    } catch (error) { say(error.message, 'error'); }
    finally { setReadinessBusy(false); }
  };

  const saveReadiness = async (trip) => {
    const amount = Number(budgetCeiling);
    if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) {
      say('Enter a whole-number budget from ₹1 to ₹10 crore.', 'error');
      return;
    }
    setReadinessBusy(true);
    try {
      const response = await api.put(`/trips/${trip.id}/budget-readiness`, { budgetCeiling: amount });
      setReadiness(response.data);
      trackAppEvent('budget_readiness_saved', 'Trips');
      successFeedback();
      say('Your budget limit is private. The group sees only an aggregate summary.', 'success');
    } catch (error) { errorFeedback(); say(error.message, 'error'); }
    finally { setReadinessBusy(false); }
  };

  // Organizers share a private invite link (friends join straight away); others share the trip.
  const shareTrip = async (trip) => {
    setBusyId(trip.id);
    try {
      let url = `${WEBSITE_URL}/trips/${trip.id}`;
      let text = `Check out this trip to ${trip.destination} on PickAndSync:`;
      if (isMine(trip)) {
        const res = await api.post(`/trips/${trip.id}/invite`, {});
        url = res.data?.appShareUrl || res.data?.shareUrl || url;
        text = `Join my trip "${trip.title}" to ${trip.destination} on PickAndSync — tap to join:`;
      } else {
        const res = await api.get(`/trips/${trip.id}`).catch(() => null);
        url = res?.data?.appShareUrl || url;
      }
      await Share.share({ message: `${text} ${url}`, title: trip.title });
    } catch (error) {
      say(error.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const openGroupPlan = (trip) => {
    const url = `${WEBSITE_URL}/trips/${trip.id}?tab=itinerary&utm_source=customer_app`;
    Linking.openURL(url).catch(() => say('Could not open the shared trip plan. Try again in your browser.', 'error'));
  };

  const joinTrip = async (trip, inviteCode = null) => {
    if (!user) {
      say('Sign in first, then you can join a trip.');
      setTab('Account');
      return;
    }
    setBusyId(trip.id);
    say('');
    setNeedsVerification(false);
    try {
      const res = await api.post(`/trips/${trip.id}/join`, inviteCode ? { inviteCode } : {});
      if (res.approved) {
        setTrips((current) => current.map((item) => item.id === trip.id ? { ...item, canCheckBudget: true } : item));
        setPendingJoinIds(current => { const next = new Set(current); next.delete(trip.id); return next; });
        trackAppEvent('trip_join_completed', 'Trips');
      } else {
        setPendingJoinIds(current => new Set(current).add(trip.id));
      }
      successFeedback();
      say(res.approved ? `You joined ${trip.title}.` : `Request sent. The organizer of ${trip.title} will review it.`, 'success');
    } catch (error) {
      if (/verif|aadhaar|licen[cs]e|kyc/i.test(error.message)) setNeedsVerification(true);
      errorFeedback();
      say(error.message, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const createTrip = async () => {
    if (!user) {
      say('Sign in first, then you can create a trip.');
      setTab('Account');
      return;
    }
    if (!form.title.trim() || !form.destination.trim()) {
      errorFeedback();
      say('Trip title and destination are required.', 'error');
      return;
    }
    if (!isValidDateRange(form.startDate, form.endDate)) {
      errorFeedback();
      say('Choose a valid start and end date.', 'error');
      return;
    }

    setCreating(true);
    say('');
    try {
      const descriptionParts = [form.description.trim()];
      if (form.meetingPoint.trim()) descriptionParts.push(`Meeting point: ${form.meetingPoint.trim()}`);
      const response = await api.post('/trips', {
        title: form.title.trim(),
        destination: form.destination.trim(),
        description: descriptionParts.filter(Boolean).join('\n\n') || null,
        startDate: form.startDate,
        endDate: form.endDate,
        maxParticipants: Number(form.maxParticipants) || 6,
        budgetEstimate: form.budgetEstimate ? Number(form.budgetEstimate) : null,
        isPublic: form.isPublic,
        coverImageUrl: null,
      });
      setForm(defaultForm);
      setMode('mine');
      setTrips((current) => [response.data, ...current].filter(Boolean));
      await loadTrips();
      successFeedback();
      say('Trip created. You can invite friends or open Trip expenses below.', 'success');
    } catch (error) {
      errorFeedback();
      say(error.message, 'error');
    } finally {
      setCreating(false);
    }
  };

  if (expenseTrip && user) return (
    <TripExpensesScreen key={`${user.id}/${expenseTrip.id}`} trip={expenseTrip} user={user} layout={layout} onBack={closeExpenses} registerRefresh={registerRefresh} />
  );

  return (
    <View>
      <PageIntro
        eyebrow="GROUP TRIPS"
        icon="3d-trips"
        title="Travel together, plan together."
        description="Join an open trip or start your own and invite friends with one link."
        layout={layout}
      />

      <AppButton variant="ghost" icon="git-compare-outline" onPress={() => setTab('Split')}>Split expenses as a guest</AppButton>

      <SegmentedControl options={MODES} value={mode} onChange={changeMode} />

      {mode === 'create' ? (
        <Surface style={styles.createPanel}>
          <SectionHeader title="Trip details" subtitle="Everything here can be changed later on the website." />
          <ResponsiveGrid columns={layout.formColumns} gap={12}>
            <Field label="TRIP TITLE" icon="flag-outline" value={form.title} onChangeText={(value) => updateForm('title', value)} placeholder="Weekend in Manali" />
            <Field label="DESTINATION" icon="location-outline" value={form.destination} onChangeText={(value) => updateForm('destination', value)} placeholder="Manali" autoCapitalize="words" />
            <DateStepper label="STARTS" value={form.startDate} min={today} onChange={changeStart} />
            <DateStepper label="ENDS" value={form.endDate} min={form.startDate} onChange={(value) => updateForm('endDate', value)} />
            <Field label="MAX PEOPLE" icon="people-outline" value={form.maxParticipants} onChangeText={(value) => updateForm('maxParticipants', value.replace(/\D/g, ''))} placeholder="6" keyboardType="number-pad" maxLength={3} />
            <Field label="BUDGET PER PERSON (₹)" icon="cash-outline" value={form.budgetEstimate} onChangeText={(value) => updateForm('budgetEstimate', value.replace(/\D/g, ''))} placeholder="12000" keyboardType="number-pad" maxLength={7} />
          </ResponsiveGrid>
          <Field label="MEETING POINT" icon="navigate-outline" value={form.meetingPoint} onChangeText={(value) => updateForm('meetingPoint', value)} placeholder="City centre, metro station, cafe..." />
          <Field label="DESCRIPTION" value={form.description} onChangeText={(value) => updateForm('description', value)} placeholder="Tell travellers what to expect" multiline />
          <ToggleRow
            icon={form.isPublic ? 'globe-outline' : 'lock-closed-outline'}
            title={form.isPublic ? 'Public trip' : 'Private, invite-only'}
            subtitle={form.isPublic ? 'Anyone can find it and ask to join.' : 'Only people with your invite link can join.'}
            value={form.isPublic}
            onValueChange={(value) => updateForm('isPublic', value)}
          />
          <AppButton icon="rocket-outline" onPress={createTrip} loading={creating}>{creating ? 'Creating…' : 'Create Trip'}</AppButton>
          <Notice tone={tone}>{message}</Notice>
        </Surface>
      ) : mode === 'mine' ? (
        <>
          <SectionHeader title="My trips" subtitle="Open a trip to split costs and settle balances." />
          <Notice tone={tone}>{message}</Notice>
          {!user ? (
            <AppButton icon="log-in-outline" onPress={() => setTab('Account')}>Sign in to see your trips</AppButton>
          ) : loadingMine && !myTrips.length ? (
            <Surface><SkeletonList rows={3} /></Surface>
          ) : myTrips.length ? (
            <>
              <ResponsiveGrid columns={layout.cardColumns} gap={14} style={styles.listGap}>
                {myTrips.map((trip) => (
                  <Surface key={trip.id}>
                    <Text style={styles.tripTitle}>{trip.title}</Text>
                    <Text style={styles.destinationText}>{trip.destination}</Text>
                    <Meta icon="calendar-outline">{shortDate(trip.startDate)}</Meta>
                    <View style={styles.tripActions}>
                      <AppButton icon="receipt-outline" onPress={() => { setExpenseTrip(trip); setTab('Trips'); }}>Trip expenses</AppButton>
                      {isMine(trip) && <AppButton variant="ghost" icon="share-social-outline" loading={busyId === trip.id} onPress={() => shareTrip(trip)}>Invite friends</AppButton>}
                    </View>
                  </Surface>
                ))}
              </ResponsiveGrid>
              {myTripsMore && <AppButton variant="ghost" disabled={loadingMine} onPress={() => loadMyTrips(myTripsPage + 1)}>Show more trips</AppButton>}
            </>
          ) : (
            <Surface><EmptyState icon="people-outline" title="No trips yet" text="Create a trip or join one to start tracking shared costs." actionLabel="Discover trips" onAction={() => changeMode('discover')} /></Surface>
          )}
        </>
      ) : (
        <>
          <SectionHeader title="Open trips" subtitle="Public trips looking for travellers." actionLabel="New trip" actionIcon="add" onAction={() => setMode('create')} />
          <Notice tone={tone}>{message}</Notice>
          {(loadingLinkedTrip || linkedTrip) && (
            <Surface style={styles.listGap}>
              <SectionHeader title={loadingLinkedTrip ? 'Opening shared trip…' : linkedTrip.title} subtitle={linkedTrip?.destination || 'Loading trip details'} />
              {!!linkedTrip?.description && <Text style={styles.tripText}>{linkedTrip.description}</Text>}
              {!!linkedTrip?.startDate && <Meta icon="calendar-outline">{shortDate(linkedTrip.startDate)}</Meta>}
              {!!linkedTrip && <AppButton icon="people-outline" onPress={() => joinTrip(linkedTrip, linkedTrip.inviteCode)} loading={busyId === linkedTrip.id}>Join this trip</AppButton>}
              <AppButton variant="ghost" onPress={() => { setLinkedTrip(null); clearSharedTripLink?.(); }}>Close</AppButton>
            </Surface>
          )}
          {needsVerification && (
            <AppButton variant="ghost" icon="shield-checkmark-outline" onPress={() => Linking.openURL(`${WEBSITE_URL}/verify`)}>Verify your ID on the website</AppButton>
          )}
          {!loaded ? (
            <Surface style={styles.listGap}><SkeletonList rows={3} /></Surface>
          ) : trips.length ? (
            <ResponsiveGrid columns={layout.cardColumns} gap={14} style={styles.listGap}>
              {trips.map((trip) => {
                const going = trip._count?.members;
                const mine = isMine(trip);
                return (
                  <Surface key={trip.id} style={styles.tripCard}>
                    <View style={styles.tripTop}>
                      <Pill tone={mine ? 'gold' : 'green'} icon={mine ? 'star' : 'radio-button-on'}>{mine ? 'Your trip' : 'Open'}</Pill>
                      {!trip.isPublic && <Pill tone="gray" icon="lock-closed-outline">Private</Pill>}
                    </View>
                    <Text style={styles.tripTitle}>{trip.title}</Text>
                    <View style={styles.destination}>
                      <Icon name="location" size={16} color={colors.blueDark} />
                      <Text style={styles.destinationText}>{trip.destination}</Text>
                    </View>
                    {!!trip.description && <Text numberOfLines={3} style={styles.tripText}>{trip.description}</Text>}
                    <View style={styles.metaGrid}>
                      <Meta icon="calendar-outline">
                        {shortDate(trip.startDate)}{trip.endDate && String(trip.endDate).slice(0, 10) !== String(trip.startDate).slice(0, 10) ? ` → ${shortDate(trip.endDate)}` : ''}
                      </Meta>
                      <Meta icon="people-outline">{Number.isFinite(going) ? `${going} of ${trip.maxParticipants || 6} going` : `Up to ${trip.maxParticipants || 6} people`}</Meta>
                      {!!trip.budgetEstimate && <Meta icon="cash-outline">{rupees(trip.budgetEstimate)} per person</Meta>}
                    </View>
                    {!!trip.budgetEstimate && user && (mine || trip.canCheckBudget) && <View style={styles.readinessBox}>
                      <AppButton compact variant="ghost" icon="wallet-outline" disabled={readinessBusy} onPress={() => readinessTripId === trip.id ? setReadinessTripId(null) : openReadiness(trip)}>
                        {readinessTripId === trip.id ? 'Hide budget fit' : 'Check budget fit'}
                      </AppButton>
                      {readinessTripId === trip.id && <View style={styles.readinessContent}>
                        <Text style={styles.tripText}>Your limit is private. The group sees only an aggregate after three responses.</Text>
                        {readiness && <Text accessibilityLiveRegion="polite" style={styles.tripText}>{readiness.readyCount == null
                          ? `${readiness.responseCount} response${readiness.responseCount === 1 ? '' : 's'} · ${readiness.remainingResponses} more needed for a group summary.`
                          : `${readiness.readyCount} of ${readiness.responseCount} respondents fit the ${rupees(trip.budgetEstimate)} estimate.`}</Text>}
                        <Field label="MAXIMUM COMFORTABLE SPEND (₹)" value={budgetCeiling} onChangeText={(value) => setBudgetCeiling(value.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={9} placeholder="12000" />
                        <AppButton compact loading={readinessBusy} disabled={readinessBusy} onPress={() => saveReadiness(trip)}>Save private budget fit</AppButton>
                      </View>}
                    </View>}
                    <View style={styles.tripActions}>
                      <AppButton compact variant="ghost" icon="map-outline" onPress={() => openGroupPlan(trip)} style={styles.flex}>Plan</AppButton>
                      {!mine && (
                        <AppButton compact icon={pendingJoinIds.has(trip.id) ? 'time-outline' : 'person-add-outline'} loading={busyId === trip.id} disabled={pendingJoinIds.has(trip.id)} onPress={() => joinTrip(trip)} style={styles.flex}>{pendingJoinIds.has(trip.id) ? 'Request pending' : 'Join'}</AppButton>
                      )}
                      <AppButton compact variant={mine ? 'primary' : 'ghost'} icon={mine ? 'paper-plane-outline' : 'share-social-outline'} disabled={busyId === trip.id} onPress={() => shareTrip(trip)} style={styles.flex}>
                        {mine ? 'Invite friends' : 'Share'}
                      </AppButton>
                    </View>
                    {pendingJoinIds.has(trip.id) && <View style={styles.readinessBox}>
                      <Text style={styles.tripText}>The organizer needs to approve your request before budget fit is available. Refresh after approval.</Text>
                      <AppButton compact variant="ghost" loading={!loaded} onPress={loadTrips}>Refresh membership</AppButton>
                    </View>}
                  </Surface>
                );
              })}
            </ResponsiveGrid>
          ) : loadingLinkedTrip || linkedTrip ? null : (
            <Surface style={styles.listGap}>
              <EmptyState icon="map-outline" title="No open trips yet" text="Start the first one, then invite friends with a link." actionLabel="Create a trip" actionIcon="add-circle-outline" onAction={() => setMode('create')} />
            </Surface>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  createPanel: { marginBottom: 18 },
  listGap: { marginTop: 6 },
  tripCard: { minHeight: 200 },
  tripTop: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  tripTitle: { color: colors.navy, fontSize: 20, fontWeight: '900' },
  destination: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, marginBottom: 8 },
  destinationText: { color: colors.blueDark, fontSize: 15, fontWeight: '800' },
  tripText: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 10 },
  metaGrid: { gap: 5 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  metaText: { color: colors.navySoft, fontSize: 13, fontWeight: '700' },
  tripActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  readinessBox: { marginTop: 10, padding: 10, borderRadius: 14, backgroundColor: colors.blueSoft, gap: 8 },
  readinessContent: { gap: 8 },
});
