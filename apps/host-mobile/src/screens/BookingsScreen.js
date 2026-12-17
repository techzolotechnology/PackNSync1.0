import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../api';
import { useHost } from '../data';
import { hostAmount, money, shortDate, vehicleName } from '../model';
import { Badge, Body, Button, c, Card, Chips, DetailSummary, Empty, Field, Label, Notice, PageIntro, Row, Sheet, Title } from '../ui';
import CharterInquiries from './CharterInquiries';

import BookingInspectionPanel from './BookingInspectionPanel';
export default function BookingsScreen({ initialMode = 'rentals', layout }) {
  const [mode, setMode] = useState(initialMode);
  const { resources, refresh } = useHost();
  const [filter, setFilter] = useState('PENDING');
  const [search, setSearch] = useState('');
  const [decision, setDecision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [inspectionOpenId, setInspectionOpenId] = useState(null);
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
    setInspectionOpenId((current) => current === booking.id ? null : booking.id);
  };
  return <View>
    <PageIntro icon="3d-trips" title="Bookings & requests" description="Review requests, payment status and upcoming rentals." layout={layout} />
    <Chips selected={mode} onChange={setMode} options={[{ key: 'rentals', label: 'Road rentals', icon: '3d-car' }, { key: 'charters', label: 'Helicopter enquiries', icon: '3d-helicopter' }]} />
    {mode === 'charters' ? <CharterInquiries /> : <>
    {message ? <Notice>{message}</Notice> : null}
    <Field label="Find a booking" placeholder="Guest, car or booking ID" value={search} onChangeText={setSearch} />
    <Chips selected={filter} onChange={setFilter} options={[{ key: 'PENDING', label: `Requests (${bookings.filter((b) => b.status === 'PENDING').length})` }, { key: 'CONFIRMED', label: 'Awaiting payment' }, { key: 'PAID', label: 'Paid' }, { key: 'all', label: 'All bookings' }]} />
    {visible.map((booking) => <Card key={booking.id}>
      <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><View style={{ flex: 1 }}><Title style={{ fontSize: 21 }}>{vehicleName(booking.listing.vehicle)}</Title><Body>{booking.listing.vehicle.licensePlate}</Body></View><Badge tone={booking.status === 'PAID' ? 'green' : booking.status === 'PENDING' ? 'amber' : 'gray'}>{statusLabel(booking.status)}</Badge></Row>
      <View style={{ backgroundColor: c.bg, borderRadius: 13, padding: 14, gap: 6, marginVertical: 16 }}><Label>{booking.renter?.name || 'Guest'}</Label><Body>{shortDate(booking.startDate)} – {shortDate(booking.endDate)} · {booking.listing.location}</Body></View>
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><Body>Your booking amount</Body><Title style={{ fontSize: 21 }}>{money(hostAmount(booking), booking.listing.currency)}</Title></Row>
      <Body style={{ marginTop: 5, fontSize: 12 }}>Booking #{booking.id.slice(0, 8)} · Guest total {money(booking.totalPrice, booking.listing.currency)}</Body>
      {booking.status === 'PENDING' && <Row style={{ marginTop: 17, flexDirection: layout.stackCards ? 'column' : 'row', alignItems: 'stretch' }}><Button secondary style={{ flex: layout.stackCards ? 0 : 1 }} onPress={() => { setDecision({ booking, status: 'REJECTED' }); setError(''); }}>Decline</Button><Button style={{ flex: layout.stackCards ? 0 : 1 }} icon="checkmark" onPress={() => { setDecision({ booking, status: 'CONFIRMED' }); setError(''); }}>Accept</Button></Row>}
      {booking.status === 'CONFIRMED' && <Body style={{ marginTop: 12, color: c.amber }}>Accepted · Waiting for guest payment before pickup.</Body>}
      {booking.status === 'PAID' && <Body style={{ marginTop: 12, color: c.green }}>Paid · Check your earnings for release status.</Body>}
      {booking.status === 'PAID' && <View style={{ marginTop: 12 }}>
        <Button secondary icon="camera-outline" onPress={() => openInspection(booking)}>
          {inspectionOpenId === booking.id ? 'Hide pickup / return evidence' : 'Review pickup / return evidence'}
        </Button>
        {inspectionOpenId === booking.id && <View style={{ marginTop: 12 }}><BookingInspectionPanel booking={booking} /></View>}
      </View>}
    </Card>)}
    {!visible.length && !resources.bookings?.error && <Empty icon="file-tray-outline" title="You’re all caught up" text="Bookings matching this view will appear here. Pull down to refresh whenever you need." />}
    {decision && <Sheet visible title={decision.status === 'CONFIRMED' ? 'Accept this request?' : 'Decline this request?'} onClose={() => { if (!busy) setDecision(null); }}>
      {error ? <Notice error>{error}</Notice> : null}
      <DetailSummary icon="3d-bookings" title={vehicleName(decision.booking.listing.vehicle)} detail={`${decision.booking.renter?.name || 'Guest'} · ${shortDate(decision.booking.startDate)} – ${shortDate(decision.booking.endDate)}`} />
      <Notice>{decision.status === 'CONFIRMED' ? 'Confirm that the vehicle is available for these dates. The guest will be notified and asked to pay.' : 'The guest will be notified that you cannot accept these dates.'}</Notice>
      <Button busy={busy} danger={decision.status === 'REJECTED'} onPress={decide}>{decision.status === 'CONFIRMED' ? 'Accept request' : 'Decline request'}</Button>
    </Sheet>}
    </>}
  </View>;
}
export const statusLabel = (status) => ({ PENDING: 'Request', CONFIRMED: 'Accepted', PAID: 'Paid', CANCELLED: 'Cancelled', REJECTED: 'Declined' }[status] || status);
