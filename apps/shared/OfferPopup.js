import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

const gift = require('../mobile/assets/icons-3d/gift.png');
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
});

export default function OfferPopup({ api, enabled }) {
  const { height } = useWindowDimensions();
  const [offers, setOffers] = useState([]);
  const [claimed, setClaimed] = useState({});
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(false);
  const dismissed = useRef(new Set());
  const claiming = useRef(false);

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let loading = false;
    async function load() {
      if (loading || claiming.current) return;
      loading = true;
      try {
        const result = await api.get('/offers/popup');
        if (!current) return;
        const unseen = (result.data || []).filter(offer => !dismissed.current.has(offer.id));
        setOffers(unseen);
        setClaimed({});
        setError(null);
        setOpen(unseen.length > 0);
      } catch {
        // An optional offer should never block the dashboard.
      } finally {
        loading = false;
      }
    }
    load();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') load();
    });
    return () => { current = false; subscription.remove(); };
  }, [api, enabled]);

  const close = () => {
    if (claiming.current) return;
    offers.forEach(offer => dismissed.current.add(offer.id));
    setOpen(false);
  };

  const claim = async offer => {
    if (claiming.current || claimed[offer.id]) return;
    claiming.current = true;
    setBusy(offer.id);
    setError(null);
    try {
      const result = await api.post('/offers/' + encodeURIComponent(offer.id) + '/claim', {});
      dismissed.current.add(offer.id);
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

  if (!enabled || !open || !offers.length) return null;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={close}>
      <View style={styles.backdrop}>
        <View style={[styles.panel, { maxHeight: height * 0.88 }]} accessibilityViewIsModal>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={styles.heading}>
              <Image source={gift} style={styles.gift} resizeMode="contain" accessible={false} />
              <Text accessibilityRole="header" style={styles.title}>Your offers</Text>
            </View>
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
              <Text style={styles.closeText}>{Object.keys(claimed).length ? 'Close offers' : 'Maybe later'}</Text>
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
