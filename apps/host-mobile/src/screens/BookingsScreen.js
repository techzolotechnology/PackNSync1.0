import { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { api } from '../api';
import { useHost } from '../data';
import { hostAmount, money, shortDate, vehicleName } from '../model';
import { Badge, Body, Button, c, Card, Chips, Empty, Field, Label, Notice, Row, Section, Sheet, Title } from '../ui';
import CharterInquiries from './CharterInquiries';

export default function BookingsScreen({ initialMode = 'rentals' }) {
  const [mode, setMode] = useState(initialMode);
  const { resources, refresh } = useHost();
  const [filter, setFilter] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [inspectionOpenId, setInspectionOpenId] = useState(null);
  const [inspections, setInspections] = useState({});
  const [inspectionBusyId, setInspectionBusyId] = useState(null);
  const [inspectionError, setInspectionError] = useState('');
  const [disputeReason, setDisputeReason] = useState('');
  const bookings = resources.bookings?.data || [];
  const visible = bookings.filter((b) => (filter === 'all' || b.status === filter) && `${vehicleName(b.listing.vehicle)} ${b.renter?.name || ''} ${b.id}`.toLowerCase().includes(search.toLowerCase()));
  const decide = async () => {
    setBusy(true); setError('');
    try {
      await api.patch(`/rentals/bookings/${decision.booking.id}/respond`, { status: decision.status });
      setMessage(decision.status === 'CONFIRMED' ? 'Request accepted. The guest can now pay for their booking.' : 'Request declined. The guest has been notified.');
      setDecision(null);
      await refresh();
    } catch (err) { setError(err.message); await refresh(); } finally { setBusy(false); }
  };
  const openInspection = async (booking) => {
    if (inspectionOpenId === booking.id) { setInspectionOpenId(null); return; }
    setInspectionOpenId(booking.id);
    setInspectionError('');
    if (inspections[booking.id]) return;
    setInspectionBusyId(booking.id);
    try {
      const response = await api.get(`/rentals/bookings/${booking.id}/inspection`);
      setInspections((current) => ({ ...current, [booking.id]: response.data }));
    } catch (err) { setInspectionError(err.message); }
    finally { setInspectionBusyId(null); }
  };
  const respondInspection = async (bookingId, action, stage) => {
    setInspectionBusyId(bookingId); setInspectionError('');
    try {
      const response = action === 'confirm'
        ? await api.post(`/rentals/bookings/${bookingId}/inspection/confirm`, { stage })
        : await api.post(`/rentals/bookings/${bookingId}/inspection/dispute`, { reason: disputeReason.trim() });
      setInspections((current) => ({ ...current, [bookingId]: response.data }));
      setDisputeReason('');
    } catch (err) { setInspectionError(err.message); }
    finally { setInspectionBusyId(null); }
  };
  return <View>
    <Section title="Bookings & requests" /><Body style={{ marginBottom: 20 }}>Review every journey before handing over your keys.</Body>
    <Chips selected={mode} onChange={setMode} options={[{ key: 'rentals', label: 'Road rentals' }, { key: 'charters', label: 'Helicopter enquiries' }]} />
    {mode === 'charters' ? <CharterInquiries /> : <>
    {message ? <Notice>{message}</Notice> : null}
    <Field label="Find a booking" placeholder="Guest, car or booking ID" value={search} onChangeText={setSearch} />
    <Chips selected={filter} onChange={setFilter} options={[{ key: 'PENDING', label: `Requests (${bookings.filter((b) => b.status === 'PENDING').length})` }, { key: 'CONFIRMED', label: 'Awaiting payment' }, { key: 'PAID', label: 'Paid' }, { key: 'all', label: 'All bookings' }]} />
    {visible.map((booking) => <Card key={booking.id}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><View style={{ flex: 1 }}><Title style={{ fontSize: 21 }}>{vehicleName(booking.listing.vehicle)}</Title><Body>{booking.listing.vehicle.licensePlate}</Body></View><Badge tone={booking.status === 'PAID' ? 'green' : booking.status === 'PENDING' ? 'amber' : 'gray'}>{statusLabel(booking.status)}</Badge></Row>
      <View style={{ backgroundColor: c.bg, borderRadius: 13, padding: 14, gap: 6, marginVertical: 16 }}><Label>{booking.renter?.name || 'Guest'}</Label><Body>{shortDate(booking.startDate)} – {shortDate(booking.endDate)} · {booking.listing.location}</Body></View>
      <Row style={{ justifyContent: 'space-between' }}><Body>Your booking amount</Body><Title style={{ fontSize: 21 }}>{money(hostAmount(booking), booking.listing.currency)}</Title></Row>
      <Body style={{ marginTop: 5, fontSize: 12 }}>Booking #{booking.id.slice(0, 8)} · Guest total {money(booking.totalPrice, booking.listing.currency)}</Body>
      {booking.status === 'PENDING' && <Row style={{ marginTop: 17 }}><Button secondary style={{ flex: 1 }} onPress={() => { setDecision({ booking, status: 'REJECTED' }); setError(''); }}>Decline</Button><Button style={{ flex: 1 }} icon="checkmark" onPress={() => { setDecision({ booking, status: 'CONFIRMED' }); setError(''); }}>Accept</Button></Row>}
      {booking.status === 'CONFIRMED' && <Body style={{ marginTop: 12, color: c.amber }}>Accepted · Waiting for guest payment before pickup.</Body>}
      {booking.status === 'PAID' && <Body style={{ marginTop: 12, color: c.green }}>Paid · Check your earnings for release status.</Body>}
      {booking.status === 'PAID' && <View style={{ marginTop: 12 }}>
        <Button secondary icon="camera-outline" busy={inspectionBusyId === booking.id} onPress={() => openInspection(booking)}>
          {inspectionOpenId === booking.id ? 'Hide pickup / return evidence' : 'Review pickup / return evidence'}
        </Button>
        {inspectionOpenId === booking.id && <View style={{ marginTop: 12, gap: 10 }}>
          {inspectionError ? <Notice error>{inspectionError}</Notice> : null}
          {inspections[booking.id] ? <InspectionReport report={inspections[booking.id]} busy={inspectionBusyId === booking.id} reason={disputeReason} onReason={setDisputeReason} onConfirm={(stage) => respondInspection(booking.id, 'confirm', stage)} onDispute={() => respondInspection(booking.id, 'dispute')} /> : <Body>Loading inspection record…</Body>}
        </View>}
      </View>}
    </Card>)}
    {!visible.length && !resources.bookings?.error && <Empty icon="file-tray-outline" title="You’re all caught up" text="Bookings matching this view will appear here. Pull down to refresh whenever you need." />}
    {decision && <Sheet visible title={decision.status === 'CONFIRMED' ? 'Accept this request?' : 'Decline this request?'} onClose={() => { if (!busy) setDecision(null); }}>
      {error ? <Notice error>{error}</Notice> : null}
      <Title style={{ fontSize: 23 }}>{vehicleName(decision.booking.listing.vehicle)}</Title><Body>{decision.booking.renter?.name} · {shortDate(decision.booking.startDate)} – {shortDate(decision.booking.endDate)}</Body>
      <Notice>{decision.status === 'CONFIRMED' ? 'Confirm that the vehicle is available for these dates. The guest will be notified and asked to pay.' : 'The guest will be notified that you cannot accept these dates.'}</Notice>
      <Button busy={busy} danger={decision.status === 'REJECTED'} onPress={decide}>{decision.status === 'CONFIRMED' ? 'Accept request' : 'Decline request'}</Button>
    </Sheet>}
    </>}
  </View>;
}

function InspectionReport({ report, busy, reason, onReason, onConfirm, onDispute }) {
  const hostId = report.host?.id;
  const stages = [['checkin', 'Pickup'], ['checkout', 'Return']].filter(([key]) => report[key]);
  return <View style={{ padding: 14, gap: 10, borderRadius: 14, backgroundColor: c.bg }}>
    <Label>Evidence status · {report.reviewStatus || 'NOT_STARTED'}</Label>
    <Body>Photos and comments document both sides’ reports; confirmation does not determine liability or charges.</Body>
    {stages.length ? stages.map(([key, title]) => {
      const confirmed = Boolean(hostId && report.confirmations?.[key]?.[hostId]);
      return <View key={key} style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderColor: c.line }}>
        <Title style={{ fontSize: 17 }}>{title} · {report[key].images?.length || 0} photos</Title>
        {(report[key].images || []).map((image) => <View key={image.id} style={{ gap: 6 }}>
          <Text style={{ color: c.text, fontWeight: '700' }}>{image.angle}</Text>
          {image.url && <Image source={{ uri: API_BASE(image.url), headers: api.authorizationHeaders() }} accessibilityLabel={`${title} ${image.angle}`} resizeMode="contain" style={{ width: '100%', height: 190, borderRadius: 12, backgroundColor: c.white }} />}
          <Body>{image.condition === 'damage_reported' ? 'Damage reported' : image.condition === 'no_visible_damage' ? 'No visible damage reported' : 'No note added'}</Body>
          {(image.findings || image.damages || []).map((item, index) => <Body key={index}>{item.type} · {item.severity}: {item.note}</Body>)}
        </View>)}
        {confirmed ? <Badge tone="green">You confirmed this stage</Badge> : <Button secondary busy={busy} onPress={() => onConfirm(key)}>Confirm {title.toLowerCase()} evidence</Button>}
      </View>;
    }) : <Body>No pickup or return evidence has been submitted yet.</Body>}
    {!!stages.length && <>
      <Field label="Dispute reason (at least 10 characters)" value={reason} onChangeText={onReason} multiline maxLength={2000} />
      <Button danger busy={busy} disabled={reason.trim().length < 10} onPress={onDispute}>Dispute inspection evidence</Button>
    </>}
  </View>;
}

function API_BASE(path) {
  const { API_URL } = require('../config');
  return `${API_URL}${path}`;
}
export const statusLabel = (status) => ({ PENDING: 'Request', CONFIRMED: 'Accepted', PAID: 'Paid', CANCELLED: 'Cancelled', REJECTED: 'Declined' }[status] || status);
