import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { api } from '../api';
import { WEBSITE_URL } from '../backendConfig';
import { colors } from '../theme';
import { AppButton, Icon, Notice, PageIntro, Pill, Surface } from '../components/ui';

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Dates to be confirmed' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

function DetailMeta({ icon, children }) {
  return <View style={styles.meta}><Icon name={icon} size={14} color={colors.subtle} /><Text style={styles.metaText}>{children}</Text></View>;
}

export default function TripInviteScreen({ tripId, inviteCode, user, setTab, onClose, layout }) {
  const [trip, setTrip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [tone, setTone] = useState('gold');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setMessage('');
    api.get(`/trips/${encodeURIComponent(tripId)}`, inviteCode ? { invite: inviteCode } : undefined)
      .then((response) => { if (active) setTrip(response.data); })
      .catch((error) => { if (active) setMessage(error.message || 'This trip invite is unavailable.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [tripId, inviteCode]);

  const join = async () => {
    if (!user) {
      setMessage('Sign in first. We’ll bring you back to this invite afterward.');
      setTone('gold');
      setTab('Account');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await api.post(`/trips/${encodeURIComponent(tripId)}/join`, inviteCode ? { inviteCode } : {});
      setTone('green');
      setMessage(response.approved ? 'You joined this trip.' : 'Your request was sent to the trip organiser.');
    } catch (error) {
      setTone('error');
      setMessage(error.message || 'Could not join this trip.');
    } finally {
      setBusy(false);
    }
  };

  const openWebsite = () => {
    const invite = inviteCode ? `?invite=${encodeURIComponent(inviteCode)}` : '';
    Linking.openURL(`${WEBSITE_URL}/trips/${encodeURIComponent(tripId)}${invite}`);
  };

  return (
    <View>
      <PageIntro eyebrow="TRIP INVITE" icon="people" title="A trip shared with you." description="Review the plan and decide whether to join the group." layout={layout} />
      {loading ? <Surface><Text style={styles.muted}>Loading trip details…</Text></Surface> : trip ? (
        <Surface style={styles.card}>
          <View style={styles.topline}><Pill tone="blue" icon="airplane-outline">GROUP TRIP</Pill><Icon name="people-outline" size={21} color={colors.blueDark} /></View>
          <Text style={styles.title}>{trip.title}</Text>
          <View style={styles.destination}><Icon name="location-outline" size={17} color={colors.blueDark} /><Text style={styles.place}>{trip.destination}</Text></View>
          <DetailMeta icon="calendar-outline">{formatDate(trip.startDate)} – {formatDate(trip.endDate)}</DetailMeta>
          {!!trip.organizer?.name && <DetailMeta icon="person-outline">Organised by {trip.organizer.name}</DetailMeta>}
          {trip.budgetEstimate != null && <DetailMeta icon="cash-outline">About ₹{Number(trip.budgetEstimate).toLocaleString('en-IN')} per person</DetailMeta>}
          {!!trip.description && <Text style={styles.description}>{trip.description}</Text>}
          {!!trip.itineraryItems?.length && <View style={styles.itinerary}><Text style={styles.section}>Plan preview</Text>{trip.itineraryItems.slice(0, 4).map((item) => <View key={item.id} style={styles.stop}><Text style={styles.day}>Day {item.dayNumber}</Text><Text style={styles.stopTitle}>{item.title || item.name || 'Trip stop'}</Text></View>)}</View>}
          {message ? <Notice tone={tone}>{message}</Notice> : null}
          <AppButton icon="person-add-outline" onPress={join} loading={busy}>{busy ? 'Sending…' : user ? 'Join this trip' : 'Sign in to join'}</AppButton>
          <AppButton variant="ghost" icon="globe-outline" onPress={openWebsite}>Open full trip on website</AppButton>
        </Surface>
      ) : (
        <Surface style={styles.card}>
          <Notice tone="error">{message || 'This trip invite is unavailable.'}</Notice>
          <AppButton icon="refresh-outline" onPress={openWebsite}>Try opening on the website</AppButton>
        </Surface>
      )}
      <AppButton variant="ghost" icon="arrow-back-outline" onPress={onClose}>Back to trips</AppButton>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14, marginTop: 12 },
  topline: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.navy, fontSize: 25, fontWeight: '800' },
  destination: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  place: { color: colors.blueDark, fontSize: 17, fontWeight: '700' },
  muted: { color: colors.muted, paddingVertical: 14 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  metaText: { color: colors.muted, flex: 1, fontSize: 13 },
  description: { color: colors.muted, lineHeight: 22 },
  itinerary: { gap: 9, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 },
  section: { color: colors.navy, fontWeight: '800' },
  stop: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  day: { color: colors.blueDark, fontSize: 12, fontWeight: '800' },
  stopTitle: { color: colors.navy, flex: 1 },
});
