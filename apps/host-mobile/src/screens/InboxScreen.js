import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { api } from '../api';
import { useHost } from '../data';
import { money, shortDate } from '../model';
import { Badge, Body, Button, c, Card, Chips, Empty, Icon, IconBadge, Label, Notice, PageIntro, Row, Section, Title } from '../ui';

export default function InboxScreen({ navigate, layout }) {
  const { resources, refresh } = useHost();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('updates');
  const notifications = resources.notifications?.data || [];
  const unread = notifications.filter(({ isRead }) => !isRead).length;
  const readAll = async () => { setBusy(true); setError(''); try { await api.put('/notifications/read-all', {}); await refresh(); } catch (err) { setError(err.message); } finally { setBusy(false); } };
  const open = async (notification) => {
    try { await api.put(`/notifications/${notification.id}/read`, {}); await refresh(); } catch (err) { setError(err.message); }
    if (notification.data?.charterInquiryId) navigate('Charters');
    else if (notification.data?.bookingId) navigate('Bookings');
    else if (notification.type === 'PAYMENT_RECEIVED') navigate('Earnings');
  };
  return <View>
    <PageIntro title="Updates & activity" icon="3d-bookings" layout={layout} />
    <Chips selected={tab} onChange={setTab} options={[{ key: 'updates', label: `Updates${unread ? ` (${unread} unread)` : ''}` }, { key: 'wallet', label: 'Wallet activity', icon: '3d-wallet' }]} />
    {error ? <Notice error>{error}</Notice> : null}
    {tab === 'updates' ? <>
      {unread > 0 && <Button secondary busy={busy} icon="checkmark-done-outline" onPress={readAll} style={styles.read}>Mark all as read</Button>}
      {notifications.map((n) => <Pressable key={n.id} accessibilityRole="button" accessibilityLabel={`${n.isRead ? '' : 'Unread: '}${n.title}`} accessibilityHint={n.body} onPress={() => open(n)}>
        <Card style={!n.isRead && styles.unread}>
          <Row style={styles.entry}>
            <IconBadge name={n.type === 'PAYMENT_RECEIVED' ? '3d-wallet' : 'notifications-outline'} size={40} />
            <View style={styles.copy}><Label>{n.title}</Label><Body>{n.body}</Body><Body style={styles.date}>{shortDate(n.createdAt)}</Body></View>
            {!n.isRead && <Badge>New</Badge>}
          </Row>
        </Card>
      </Pressable>)}
      {!notifications.length && !resources.notifications?.error && <Empty icon="notifications-outline" title="No updates yet" text="Booking decisions, payment updates and account messages appear here." />}
    </> : <>
      <Section title="Recent transactions" />
      {resources.transactions?.error && <Notice error>{resources.transactions.error}</Notice>}
      {(resources.transactions?.data || []).map((tx) => {
        const failed = tx.status === 'FAILED';
        return <Card key={tx.id}>
          <Row style={styles.transaction}>
            {failed && <Icon name="close-circle" color={c.red} />}
            <View style={styles.copy}>
              <Label style={failed && styles.failed}>{tx.description || tx.type}</Label>
              <Body>{shortDate(tx.createdAt)} · {tx.type}</Body>
            </View>
            <Title style={[styles.amount, failed && styles.failed]}>{money(tx.amount, resources.wallet?.data?.currency)}</Title>
          </Row>
          <Badge tone={failed ? 'red' : tx.status === 'SUCCESS' ? 'green' : 'amber'}>{tx.status}</Badge>
        </Card>;
      })}
      {!resources.transactions?.data?.length && !resources.transactions?.error && <Empty icon="3d-wallet" title="No wallet activity yet" text="Released earnings, withdrawals and other wallet activity appear here." />}
    </>}
  </View>;
}
const styles = StyleSheet.create({
  read: { alignSelf: 'flex-start', marginBottom: 14 },
  unread: { borderColor: '#a9caef', backgroundColor: '#f6faff' },
  entry: { alignItems: 'flex-start' },
  copy: { flex: 1, minWidth: 0, gap: 4 },
  date: { fontSize: 12 },
  transaction: { justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 },
  amount: { fontSize: 20, flexShrink: 1 },
  failed: { color: c.red },
});
