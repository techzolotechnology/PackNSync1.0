import { Image, ImageBackground, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useHost } from '../data';
import { money, schedule, shortDate, vehicleName } from '../model';
import { Badge, Body, Button, c, Card, Empty, Icon, IconBadge, Label, Notice, Row, Section, Title } from '../ui';

export default function DashboardScreen({ user, navigate, layout }) {
  const { width, fontScale } = useWindowDimensions();
  const heroPadding = width < 360 ? 14 : 20;
  const heroWidth = Math.max(180, Math.min(width, 760) - 40 - heroPadding * 2);
  const bikeSize = Math.min(136, Math.max(64, heroWidth * (fontScale > 1.3 ? 0.2 : 0.25)));
  const copyWidth = heroWidth - bikeSize - 8;
  const { resources: r } = useHost();
  const bookings = r.bookings?.data || [];
  const pending = bookings.filter((b) => b.status === 'PENDING');
  const charterPending = (r.charters?.data || []).filter((i) => i.status === 'NEW');
  const next = schedule(bookings).slice(0, 3);
  return <View>
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 5, marginBottom: 24 }}><View style={{ flex: 1, minWidth: 0 }}><Body>Hello, {user.name?.split(' ')[0] || 'host'}</Body><Title style={{ fontSize: layout?.compact ? 27 : layout?.tablet ? 36 : 32, lineHeight: layout?.compact ? 33 : 39, marginTop: 5 }}>Ready for the next journey.</Title></View><IconBadge name="sunny" tone="amber" size={layout?.compact ? 44 : 50} /></Row>
    <ImageBackground source={require('../../assets/travel-city-diorama.png')} resizeMode="cover" imageStyle={styles.heroImage} style={[styles.hero, { paddingHorizontal: heroPadding, paddingVertical: 22 }]}>
      <View pointerEvents="none" style={styles.heroScrim} />
      <View style={[styles.heroContent, layout?.largeText && { flexDirection: 'column', alignItems: 'flex-start' }]}>
        <View style={{ width: layout?.largeText ? '100%' : copyWidth, minWidth: 0 }}>
          <Row style={{ justifyContent: 'space-between' }}><Text style={{ color: '#d7eaff', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 }}>YOUR HOSTING, IN SYNC</Text><Icon name="key-outline" color={c.yellow} size={24} /></Row>
          <Title style={{ color: c.white, fontSize: layout?.compact ? 24 : layout?.tablet ? 31 : 28, lineHeight: layout?.compact ? 30 : 35, marginTop: 20 }}>Good journeys start with a great host.</Title>
          <Body style={{ color: '#e0edfa', marginTop: 10, marginBottom: 18 }}>Keep your fleet ready. We’ll keep the details together.</Body>
          <Button icon="car-sport-outline" onPress={() => navigate('Fleet')} style={{ alignSelf: 'flex-start' }}>Manage my fleet</Button>
        </View>
        <Image source={require('../../assets/bike-3d.png')} resizeMode="contain" accessibilityLabel="3D illustration of a bicycle" style={[styles.bikeArt, { width: layout?.largeText ? Math.min(112, bikeSize) : bikeSize, height: layout?.largeText ? Math.min(112, bikeSize) : bikeSize, alignSelf: layout?.largeText ? 'center' : 'auto' }]} />
      </View>
    </ImageBackground>
    <Row style={{ alignItems: 'stretch', flexDirection: layout?.largeText ? 'column' : 'row' }}>
      <Metric label="Vehicles in your fleet" value={r.vehicles?.loaded ? String(r.vehicles.data.length) : '—'} icon="car-sport-outline" />
      <Metric label="Awaiting your reply" value={r.bookings?.loaded && r.charters?.loaded ? String(pending.length + charterPending.length) : '—'} icon="chatbox-ellipses-outline" yellow />
    </Row>
    <Row style={{ alignItems: 'stretch', flexDirection: layout?.largeText ? 'column' : 'row' }}>
      <Metric label="Upcoming earnings" value={money(r.earnings?.data?.upcoming)} icon="time-outline" />
      <Metric label="Cash in wallet" value={money(r.wallet?.data?.balance, r.wallet?.data?.currency)} icon="wallet-outline" />
    </Row>
    {r.verification?.loaded && !r.verification.data.isFullyVerified && <Notice action="Complete host setup" onAction={() => navigate('Account')}>Your identity verification needs attention before you can publish a vehicle.</Notice>}
    {pending.length > 0 && <Card style={{ backgroundColor: c.amberBg, borderColor: '#f3e3af' }}><Row><Icon name="notifications-outline" color={c.amber} /><View style={{ flex: 1 }}><Label>{pending.length} request{pending.length === 1 ? '' : 's'} waiting</Label><Body>Review the dates and guest before accepting.</Body></View></Row><Button secondary onPress={() => navigate('Bookings')} style={{ marginTop: 15 }}>Review booking requests</Button></Card>}
    {(r.charters?.data || []).some((i) => i.status === 'NEW') && <Notice action="Review charter enquiries" onAction={() => navigate('Charters')}>New helicopter charter requests are waiting for an operator quote.</Notice>}
    <Section title="Next on your schedule" action="View calendar" onAction={() => navigate('Calendar')} />
    {next.length ? next.map((event) => <Card key={`${event.booking.id}-${event.kind}`}><Row><View style={{ width: 49, height: 52, backgroundColor: c.pale, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}><Icon name={event.kind === 'Pickup' ? 'arrow-up-outline' : 'arrow-down-outline'} color={c.blue} /></View><View style={{ flex: 1 }}><Label>{vehicleName(event.booking.listing.vehicle)}</Label><Body>{event.booking.renter?.name || 'Guest'} · {shortDate(event.date)}</Body></View><Badge tone={event.kind === 'Pickup' ? 'blue' : 'green'}>{event.kind}</Badge></Row></Card>) : <Empty icon="calendar-outline" title="A clear road ahead" text="Paid bookings will appear here with their scheduled pickup and return dates." />}
    <Body style={{ marginTop: 8 }}>Schedule dates are reservation dates. They do not confirm a physical handover or return.</Body>
  </View>;
}
const styles = {
  hero: { backgroundColor: c.navy, borderRadius: 20, borderWidth: 1, borderColor: c.navy, minHeight: 250, justifyContent: 'center', overflow: 'hidden', marginBottom: 12 },
  heroImage: { borderRadius: 20 },
  heroScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5, 23, 43, 0.56)' },
  heroContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  bikeArt: { flexShrink: 0 },
};
function Metric({ label, value, icon, yellow }) {
  return <Card style={{ flex: 1, minWidth: 0, gap: 11 }}><IconBadge name={icon} tone={yellow ? 'amber' : 'blue'} size={42} /><Title style={{ fontSize: 23 }}>{value}</Title><Body style={{ fontSize: 12, lineHeight: 17 }}>{label}</Body></Card>;
}
