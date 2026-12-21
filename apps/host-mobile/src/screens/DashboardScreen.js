import { Image, ImageBackground, StyleSheet, View } from 'react-native';
import { useHost } from '../data';
import { money, schedule, shortDate, vehicleName } from '../model';
import { WebsiteButton, Badge, Body, Button, c, Card, Empty, Icon, IconBadge, Label, Notice, Row, Section, Title } from '../ui';

export default function DashboardScreen({ user, navigate, layout }) {
  const { resources: r } = useHost();
  const bookings = r.bookings?.data || [];
  const pending = bookings.filter((b) => b.status === 'PENDING');
  const charterPending = (r.charters?.data || []).filter((i) => i.status === 'NEW');
  const next = schedule(bookings).slice(0, 3);
  const column = layout.stackCards && styles.column;
  const bikeSize = layout.tablet ? 155 : 94;
  return <View>
    <ImageBackground source={require('../../assets/travel-city-diorama.png')} resizeMode="cover" imageStyle={styles.heroImage} style={[styles.hero, { padding: layout.compact ? 18 : 24 }]}>
      <View pointerEvents="none" style={styles.heroScrim} />
      <Row style={styles.heroContent}>
        <View style={styles.heroCopy}>
          <Body style={styles.heroText}>Hello, {user.name?.trim().split(/\s+/)[0] || 'host'}</Body>
          <Title style={[styles.heroTitle, { fontSize: layout.headingSize }]}>Your hosting dashboard</Title>
          <Button secondary icon="3d-car" onPress={() => navigate('Fleet')} style={styles.heroAction}>Manage my fleet</Button>
        </View>
        {!layout.stackCards && <Image source={require('../../assets/bike-3d.png')} accessible={false} importantForAccessibility="no" resizeMode="contain" style={[styles.bikeArt, { width: bikeSize, height: bikeSize }]} />}
      </Row>
    </ImageBackground>
    <WebsiteButton path="/explore?mode=planner&utm_source=host_app" icon="map-outline">Plan a trip with AI</WebsiteButton>
    {r.verification?.loaded && !r.verification.data.isFullyVerified && <Notice action="Complete host setup" onAction={() => navigate('Account')}>Your identity verification needs attention before you can publish a vehicle.</Notice>}
    {pending.length > 0 && <Notice action="Review booking requests" onAction={() => navigate('Bookings')}>{pending.length} rental request{pending.length === 1 ? '' : 's'} waiting for your reply.</Notice>}
    {charterPending.length > 0 && <Notice action="Review charter enquiries" onAction={() => navigate('Charters')}>New helicopter charter requests are waiting for an operator quote.</Notice>}
    <Section title="At a glance" />
    <Row style={[styles.metrics, column]}>
      <Metric label="Vehicles in your fleet" value={r.vehicles?.loaded ? String(r.vehicles.data.length) : '—'} icon="3d-car" stacked={layout.stackCards} />
      <Metric label="Awaiting your reply" value={r.bookings?.loaded && r.charters?.loaded ? String(pending.length + charterPending.length) : '—'} icon="3d-trips" tone="amber" stacked={layout.stackCards} />
    </Row>
    <Row style={[styles.metrics, column]}>
      <Metric label="Upcoming earnings" value={money(r.earnings?.data?.upcoming)} icon="3d-bookings" stacked={layout.stackCards} />
      <Metric label="Cash in wallet" value={money(r.wallet?.data?.balance, r.wallet?.data?.currency)} icon="3d-wallet" tone="green" stacked={layout.stackCards} />
    </Row>
    <Section title="Next on your schedule" action="View calendar" onAction={() => navigate('Calendar')} />
    {next.length ? next.map((event) => <Card key={`${event.booking.id}-${event.kind}`}><Row><View style={{ width: 49, height: 52, backgroundColor: c.pale, borderRadius: 12, justifyContent: 'center', alignItems: 'center' }}><Icon name={event.kind === 'Pickup' ? 'arrow-up-outline' : 'arrow-down-outline'} color={c.blue} /></View><View style={{ flex: 1 }}><Label>{vehicleName(event.booking.listing.vehicle)}</Label><Body>{event.booking.renter?.name || 'Guest'} · {shortDate(event.date)}</Body></View><Badge tone={event.kind === 'Pickup' ? 'blue' : 'green'}>{event.kind}</Badge></Row></Card>) : <Empty icon="calendar-outline" title="A clear road ahead" text="Paid bookings will appear here with their scheduled pickup and return dates." />}
    <Body style={{ marginTop: 8 }}>Schedule dates are reservation dates. They do not confirm a physical handover or return.</Body>
  </View>;
}
const styles = StyleSheet.create({
  hero: { backgroundColor: c.navy, borderRadius: 22, minHeight: 208, justifyContent: 'center', overflow: 'hidden', marginBottom: 16 },
  heroImage: { borderRadius: 22 },
  heroScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(9, 29, 56, 0.76)' },
  heroContent: { justifyContent: 'space-between', gap: 8 },
  heroCopy: { flex: 1, minWidth: 0, gap: 8 },
  heroTitle: { color: c.white },
  heroText: { color: '#e0edfa' },
  heroAction: { alignSelf: 'flex-start', marginTop: 8, backgroundColor: c.white },
  bikeArt: { flexShrink: 0 },
  metrics: { alignItems: 'stretch', gap: 10 },
  column: { flexDirection: 'column', gap: 0 },
  metric: { flex: 1, minWidth: 0, gap: 8 },
  metricStacked: { flex: 0 },
  metricValue: { fontSize: 22 },
  metricLabel: { fontSize: 13 },
});
function Metric({ label, value, icon, tone, stacked }) {
  return <Card style={[styles.metric, stacked && styles.metricStacked]}><IconBadge name={icon} tone={tone} size={40} /><Title style={styles.metricValue}>{value}</Title><Body style={styles.metricLabel}>{label}</Body></Card>;
}
