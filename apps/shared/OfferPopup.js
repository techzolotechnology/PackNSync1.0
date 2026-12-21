import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

const gift = require('../mobile/assets/icons-3d/gift.png');
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});

export default function OfferPopup({ api, ready, userId, onSignIn, suppress = false }) {
  const [guestDismissed, setGuestDismissed] = useState(false);

  useEffect(() => {
    if (userId) setGuestDismissed(true);
  }, [userId]);

  if (!ready || suppress || (!userId && guestDismissed)) return null;

  return <LaunchOffers key={userId ? 'account:' + userId : 'guest'} api={api} signedIn={Boolean(userId)}
    onSignIn={onSignIn} onDismiss={userId ? undefined : () => setGuestDismissed(true)} />;
}

function LaunchOffers({ api, signedIn, onSignIn, onDismiss }) {
  const { height } = useWindowDimensions();
  const [offers, setOffers] = useState([]);
  const [claimed, setClaimed] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(true);
  const [loadState, setLoadState] = useState('loading');
  const [retry, setRetry] = useState(0);
  const claiming = useRef(false);

  useEffect(() => {
    if (!signedIn || !open) return;
    let current = true;
    setLoadState('loading');
    api.get('/offers/popup').then(result => {
      if (!current) return;
      setOffers(result.data || []);
      setLoadState('ready');
    }).catch(() => {
      if (current) setLoadState('error');
    });
    return () => { current = false; };
  }, [api, signedIn, open, retry]);

  const close = () => {
    if (claiming.current) return;
    setOpen(false);
    onDismiss?.();
  };

  const claim = async offer => {
    if (claiming.current || claimed[offer.id]) return;
    claiming.current = true;
    setBusy(offer.id);
    setError(null);
    try {
      const result = await api.post('/offers/' + encodeURIComponent(offer.id) + '/claim', {});
      setClaimed(previous => ({ ...previous, [offer.id]: result.data.message }));
    } catch (err) {
      if (err.status === 404 || err.status === 409) {
        setClaimed(previous => ({ ...previous, [offer.id]: 'This offer is no longer available.' }));
      } else {
        setError({ id: offer.id, message: 'Could not claim this offer. Please try again.' });
      }
    } finally {
      claiming.current = false;
      setBusy(null);
    }
  };

  if (!open) return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={[styles.panel, { maxHeight: height * 0.88 }]} accessibilityViewIsModal>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <Image source={gift} style={styles.gift} resizeMode="contain" accessible={false} />
              <Text accessibilityRole="header" style={styles.title}>Your offers</Text>
            </View>
            {!signedIn && <View style={styles.offer}>
              <Text style={styles.body}>Sign in to see and claim offers available for your account.</Text>
              <Pressable accessibilityRole="button" onPress={() => { close(); onSignIn?.(); }} style={styles.button}>
                <Text style={styles.buttonText}>Continue to sign in</Text>
              </Pressable>
            </View>}
            {signedIn && loadState === 'loading' && <View style={styles.offer}>
              <ActivityIndicator color="#005ecb" accessibilityLabel="Loading offers" />
              <Text accessibilityLiveRegion="polite" style={styles.body}>Checking your offers…</Text>
            </View>}
            {signedIn && loadState === 'error' && <View style={styles.offer}>
              <Text accessibilityLiveRegion="polite" style={styles.body}>Your offers couldn’t load right now.</Text>
              <Pressable accessibilityRole="button" onPress={() => setRetry(value => value + 1)} style={styles.button}>
                <Text style={styles.buttonText}>Try again</Text>
              </Pressable>
            </View>}
            {signedIn && loadState === 'ready' && !offers.length && <Text accessibilityLiveRegion="polite" style={styles.body}>You have no new offers right now.</Text>}
            {offers.map(offer => (
              <View key={offer.id} style={styles.offer}>
                <Text accessibilityRole="header" style={styles.offerTitle}>{offer.title}</Text>
                <Text style={styles.summary}>{offer.summary}</Text>
                <Text style={styles.body}>{offer.message}</Text>
                {offer.validUntil && <Text style={styles.body}>Ends {dateFormat.format(new Date(offer.validUntil))}</Text>}
                {claimed[offer.id] ? <Text accessibilityLiveRegion="polite" style={styles.summary}>{claimed[offer.id]}</Text> : (
                  <Pressable accessibilityRole="button" accessibilityLabel={'Claim offer: ' + offer.title}
                    disabled={Boolean(busy)} accessibilityState={{ disabled: Boolean(busy), busy: busy === offer.id }}
                    onPress={() => claim(offer)} style={[styles.button, busy && styles.disabled]}>
                    {busy === offer.id ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Claim offer</Text>}
                  </Pressable>
                )}
                {error?.id === offer.id && <Text accessibilityLiveRegion="polite" style={styles.error}>{error.message}</Text>}
              </View>
            ))}
            <Pressable accessibilityRole="button" disabled={Boolean(busy)} onPress={close} style={styles.close}>
              <Text style={styles.closeText}>{offers.length && !Object.keys(claimed).length ? 'Maybe later' : 'Close offers'}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(16,37,68,0.56)', padding: 16 },
  panel: { width: '100%', maxWidth: 480, flexShrink: 1, borderRadius: 24, backgroundColor: '#f2f7fd', overflow: 'hidden' },
  content: { padding: 18, gap: 12 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gift: { width: 46, height: 46 },
  title: { flex: 1, color: '#102544', fontSize: 24, fontWeight: '800' },
  offer: { padding: 15, gap: 8, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#dbe6f3' },
  offerTitle: { color: '#102544', fontSize: 19, fontWeight: '800' },
  summary: { color: '#005ecb', fontSize: 15, fontWeight: '700' },
  body: { color: '#51677e', fontSize: 14, lineHeight: 20 },
  button: { minHeight: 44, padding: 10, backgroundColor: '#005ecb', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.65 },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '800', textAlign: 'center' },
  close: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: '#284463', fontWeight: '700', textAlign: 'center' },
  error: { color: '#ae3539', fontSize: 14 },
});
