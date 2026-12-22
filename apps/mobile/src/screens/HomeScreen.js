import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, SafeAreaView, StatusBar, Image, ImageBackground, Linking, StyleSheet, Text, View } from 'react-native';

import { WebView } from 'react-native-webview';
import { WEBSITE_URL } from '../backendConfig';
import { api, rupees } from '../api';
import { colors } from '../theme';
import { AppButton, Icon, IconCircle, ResponsiveGrid, Surface } from '../components/ui';
import { openHostApp } from '../utils/hostApp';

const quickActions = [
  { tab: 'Rentals', icon: '3d-car', tone: 'blue', title: 'Find a ride', caption: 'Cars, bikes & scooters' },
  { tab: 'Trips', icon: '3d-trips', tone: 'green', title: 'Group trips', caption: 'Join or start one' },
  { tab: 'Wallet', icon: '3d-wallet', tone: 'gold', title: 'Wallet', caption: 'Pay & add money' },
  { onPress: openHostApp, icon: 'key', tone: 'blue', title: 'Host a vehicle', caption: 'Open Host app' },
];

const planningActions = [
  { tab: 'Planner', icon: 'map-outline', tone: 'blue', title: 'Plan a trip', caption: 'Build a day-by-day itinerary' },
  {
    title: 'Trip Pakki Hai?', caption: 'Vote on dates & budget', icon: 'calendar-outline', tone: 'blue',
    tab: 'Poll',
  },
  { tab: 'Split', icon: 'git-compare-outline', tone: 'green', title: 'Split expenses', caption: 'No sign-in needed' },
];

const featureCards = [
  ['3d-trips', 'Travel Together', 'Join group trips and keep every shared expense clear from the first plan to the final split.'],
  ['3d-car', 'Cars & Bikes', 'Find community-hosted wheels with simple dates, transparent pricing, and one familiar flow.'],
  ['3d-identity', 'Verified people', 'Hosts and renters verify their ID before booking, so you know who you are travelling with.'],
];

const highlights = [
  ['people-outline', 'Shared trips'],
  ['git-compare-outline', 'Split fairly'],
  ['location-outline', 'Local wheels'],
];

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export default function HomeScreen({ layout, setTab, user, registerRefresh }) {
  const [webTool, setWebTool] = useState(null);
  const [webStatus, setWebStatus] = useState('loading');
  const [webViewAttempt, setWebViewAttempt] = useState(0);
  const tripPollUrl = WEBSITE_URL + '/tools/trip-pakki-hai/?utm_source=android';
  const itineraryUrl = WEBSITE_URL + '/explore?mode=planner&utm_source=android';
  const activeWebUrl = webTool === 'planner' ? itineraryUrl : tripPollUrl;
  const openLink = url => Linking.openURL(url).catch(() => Alert.alert('Unable to open link', 'Please try again in your browser.'));
  useEffect(() => {
    if (!webTool || webStatus !== 'loading') return undefined;
    const timeout = setTimeout(() => setWebStatus('error'), 20000);
    return () => clearTimeout(timeout);
  }, [webTool, webStatus, webViewAttempt]);
  const [wallet, setWallet] = useState(null);
  const [premiumBannerPrice, setPremiumBannerPrice] = useState(null);
  let shortcutColumns = 2;
  if (layout.tablet) shortcutColumns = layout.width >= 1000 ? 6 : 3;
  if (layout.compact || layout.largeText) shortcutColumns = 1;

  const loadWallet = useCallback(async () => {
    if (!user) return setWallet(null);
    const res = await api.get('/wallet').catch(() => null);
    setWallet(res?.data || null);
  }, [user]);

  useEffect(() => { loadWallet(); }, [loadWallet]);
  useEffect(() => registerRefresh?.(loadWallet), [registerRefresh, loadWallet]);
  useEffect(() => {
    let active = true;
    api.get('/pricing/premium-banner').then((res) => {
      if (active) setPremiumBannerPrice(res.data?.data?.price ?? null);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const firstName = String(user?.name || '').trim().split(/\s+/)[0];

  return (
    <View style={{ gap: layout.sectionGap }}>
      <ImageBackground
        source={require('../../assets/travel-city-diorama.png')}
        resizeMode="cover"
        imageStyle={styles.heroImage}
        style={[styles.hero, { paddingHorizontal: layout.tablet ? 42 : layout.compact ? 16 : 22, paddingVertical: layout.tablet ? 42 : 26 }]}
      >
        <View pointerEvents="none" style={styles.heroScrim} />
        <View style={styles.bubbleLarge} />
        <View style={styles.bubbleSmall} />
        <View style={styles.pinHalo}>
          <Image source={require('../../assets/pin.png')} resizeMode="contain" style={styles.pin} />
        </View>
        <Text style={styles.eyebrow}>{firstName ? `${greeting().toUpperCase()}, ${firstName.toUpperCase()}` : 'PICKANDSYNC'}</Text>
        <Text style={[styles.title, { fontSize: layout.heroTitleSize, lineHeight: layout.heroTitleSize * 1.08 }]}>
          {firstName ? 'Where to next?' : 'Travel together. Book wheels. Split fairly.'}
        </Text>
        <Text style={[styles.subtitle, layout.tablet && styles.subtitleTablet]}>
          Join group trips, rent community cars or bikes, and keep every cost clear — built for crews on the move.
        </Text>
      </ImageBackground>

      {webTool && (
        <Modal visible onRequestClose={() => setWebTool(null)}>
          <SafeAreaView style={{flex:1, backgroundColor:colors.white}}>
            <AppButton
              onPress={() => setWebTool(null)}
              style={Platform.OS === 'android' ? { marginTop: StatusBar.currentHeight || 0 } : undefined}
            >
              Back to Home
            </AppButton>
            {webStatus === 'error' ? (
              <View style={styles.webError}>
                <Text style={styles.webErrorTitle}>We couldn’t open this page.</Text>
                <Text style={styles.webErrorText}>Check your connection, then retry or open the page in your browser.</Text>
                <AppButton onPress={() => { setWebStatus('loading'); setWebViewAttempt((attempt) => attempt + 1); }}>Retry</AppButton>
                <AppButton onPress={() => openLink(activeWebUrl)}>Open in browser</AppButton>
              </View>
            ) : (
            <WebView key={webViewAttempt} source={{uri:activeWebUrl}} style={{flex:1}} startInLoadingState setSupportMultipleWindows={false}
              originWhitelist={['https://*']}
              onShouldStartLoadWithRequest={({url}) => {
                if (url.startsWith(WEBSITE_URL + '/') || url === WEBSITE_URL) return true;
                if (url.startsWith('https://wa.me/') || url.startsWith('https://calendar.google.com/')) openLink(url);
                return false;
              }}
              onLoad={() => setWebStatus((status) => status === 'error' ? status : 'loaded')}
              onError={() => setWebStatus('error')}
              onHttpError={() => setWebStatus('error')}
              onRenderProcessGone={() => setWebStatus('error')}
              renderLoading={() => <View style={styles.webLoading}><ActivityIndicator size="large" color={colors.blue} /><Text style={styles.webErrorText}>Opening trip planner…</Text></View>}
            />
            )}
          </SafeAreaView>
        </Modal>
      )}
      <ResponsiveGrid columns={layout.tablet ? 4 : 2} gap={12}>
        {quickActions.map((action) => (
          <Surface key={action.title} onPress={action.onPress ?? (() => setTab(action.tab))} style={styles.tile}>
            <IconCircle name={action.icon} tone={action.tone} size={46} />
            <Text style={styles.tileTitle}>{action.title}</Text>
            <Text style={styles.tileCaption}>{action.caption}</Text>
          </Surface>
        ))}
      </ResponsiveGrid>
      {user && wallet && (
        <Surface onPress={() => setTab('Wallet')} style={styles.walletStrip}>
          <View style={styles.walletIcon}><Icon name="wallet" size={22} color={colors.white} /></View>
          <View style={styles.flex}>
            <Text style={styles.walletLabel}>Wallet balance</Text>
            <Text style={styles.walletAmount}>{rupees(wallet.balance)}</Text>
            {wallet.promoBalance > 0 && <Text style={styles.walletPromo}>+ {rupees(wallet.promoBalance)} promo credit to spend on rentals</Text>}
          </View>
          <Icon name="chevron-forward" size={20} color="#cfe6ff" />
        </Surface>
      )}

      <View style={styles.stats}>
        {highlights.map(([icon, label]) => (
          <View key={label} style={styles.stat}>
            <Icon name={icon} size={20} color={colors.blue} />
            <Text style={styles.statLabel}>{label}</Text>
          </View>
        ))}
      </View>

      {premiumBannerPrice !== null && (
        <Surface style={[styles.premiumBanner, layout.compact && styles.premiumBannerCompact]}>
          <View style={styles.premiumCopy}>
            <View style={styles.premiumLabel}><Icon name="3d-premium" size={28} /><Text style={styles.premiumEyebrow}>PREMIUM PLACEMENT</Text></View>
            <Text style={styles.premiumTitle}>Feature your travel or rental offer</Text>
            <Text style={styles.premiumSubtitle}>₹5 for the first 30 days, then {rupees(premiumBannerPrice)}/month per banner. Auto-renews until cancelled.</Text>
          </View>
          <View style={[styles.premiumPriceBlock, layout.compact && styles.premiumPriceBlockCompact]}>
            <Text style={styles.premiumPrice}>{rupees(premiumBannerPrice)}</Text>
            <Text style={styles.premiumUnit}>per banner / month</Text>
            <AppButton compact icon="mail-outline" onPress={() => Linking.openURL('mailto:kartikgauttam@techzolo.in?subject=Premium%20banner%20trial').catch(() => {})} style={[styles.premiumButton, layout.compact && styles.premiumButtonCompact]}>
              Ask about trial
            </AppButton>
          </View>
        </Surface>
      )}

      <View>
        <Text style={styles.sectionEyebrow}>ONE PLATFORM</Text>
        <Text style={[styles.sectionTitle, { fontSize: layout.headingSize }]}>Everything stays in sync.</Text>
        <ResponsiveGrid columns={layout.cardColumns} gap={14} style={styles.featureGrid}>
          {featureCards.map(([icon, title, description]) => (
            <Surface key={title} style={styles.featureCard}>
              <IconCircle name={icon} size={44} />
              <Text style={styles.featureTitle}>{title}</Text>
              <Text style={styles.featureText}>{description}</Text>
            </Surface>
          ))}
        </ResponsiveGrid>
      </View>
      <ResponsiveGrid columns={shortcutColumns} gap={12}>
        {planningActions.map((action) => (
          <Surface key={action.title} onPress={action.onPress ?? (() => {
            if (action.tab === 'Poll' || action.tab === 'Planner') {
              const tool = action.tab === 'Planner' ? 'planner' : 'poll';
              const url = tool === 'planner' ? itineraryUrl : tripPollUrl;
              if (Platform.OS === 'web') openLink(url);
              else {
                setWebStatus('loading');
                setWebViewAttempt((attempt) => attempt + 1);
                setWebTool(tool);
              }
              return;
            }
            setTab(action.tab);
          })} style={styles.tile}>
            <IconCircle name={action.icon} tone={action.tone} size={46} />
            <Text style={styles.tileTitle}>{action.title}</Text>
            <Text style={styles.tileCaption}>{action.caption}</Text>
          </Surface>
        ))}
      </ResponsiveGrid>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  webLoading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12, backgroundColor: colors.white },
  webError: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: colors.white },
  webErrorTitle: { color: colors.navy, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  webErrorText: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  hero: { alignItems: 'center', backgroundColor: colors.navy, borderColor: colors.blueBorder, borderRadius: 28, borderWidth: 1, minHeight: 260, justifyContent: 'center', overflow: 'hidden' },
  heroImage: { borderRadius: 28 },
  heroScrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5, 23, 43, 0.48)' },
  bubbleLarge: { position: 'absolute', width: 220, height: 220, borderRadius: 110, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.08)', top: -90, right: -70 },
  bubbleSmall: { position: 'absolute', width: 120, height: 120, borderRadius: 60, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(0,123,255,0.12)', bottom: -40, left: -30 },
  pinHalo: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 2, borderColor: 'rgba(255,255,255,0.62)', marginBottom: 12, elevation: 8, shadowColor: '#001b3d', shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
  pin: { width: 54, height: 54 },
  eyebrow: { color: '#ffe08b', fontSize: 13, fontWeight: '900', letterSpacing: 1.3, marginBottom: 10, textAlign: 'center' },
  title: { color: colors.white, fontWeight: '900', letterSpacing: -1.4, maxWidth: 850, textAlign: 'center' },
  subtitle: { color: '#f0f7ff', fontSize: 16, lineHeight: 23, maxWidth: 700, marginTop: 12, textAlign: 'center' },
  subtitleTablet: { fontSize: 18, lineHeight: 27 },
  tile: { minHeight: 148, flexGrow: 1, padding: 16 },
  tileTitle: { color: colors.navy, fontSize: 16, fontWeight: '900', marginTop: 12 },
  tileCaption: { color: colors.muted, fontSize: 13, marginTop: 3, lineHeight: 18 },
  walletStrip: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.blueDark, borderColor: colors.blueDark },
  walletIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  walletLabel: { color: '#cfe6ff', fontWeight: '800', fontSize: 12, letterSpacing: 0.6 },
  walletAmount: { color: colors.white, fontSize: 24, fontWeight: '900', marginTop: 2 },
  walletPromo: { color: '#e5f1ff', fontSize: 12, marginTop: 2, fontWeight: '600' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, minWidth: 0, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: 17, paddingVertical: 13, paddingHorizontal: 6, alignItems: 'center', gap: 5 },
  statLabel: { color: colors.navySoft, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  premiumBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14, backgroundColor: colors.navy, borderColor: colors.navy },
  premiumBannerCompact: { flexDirection: 'column', alignItems: 'stretch' },
  premiumCopy: { flex: 1, minWidth: 0, gap: 5 },
  premiumLabel: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  premiumEyebrow: { color: '#ffd477', fontSize: 11, fontWeight: '900', letterSpacing: 1.1 },
  premiumTitle: { color: colors.white, fontSize: 17, fontWeight: '900' },
  premiumSubtitle: { color: '#d5e7f8', fontSize: 13, lineHeight: 18 },
  premiumPriceBlock: { alignItems: 'flex-end', gap: 3 },
  premiumPriceBlockCompact: { alignItems: 'flex-start' },
  premiumPrice: { color: colors.white, fontSize: 20, fontWeight: '900' },
  premiumUnit: { color: '#d5e7f8', fontSize: 11 },
  premiumButton: { marginTop: 6, paddingHorizontal: 10 },
  premiumButtonCompact: { alignSelf: 'stretch' },
  sectionEyebrow: { color: colors.blue, fontSize: 12, letterSpacing: 1.3, fontWeight: '900', marginTop: 6 },
  sectionTitle: { color: colors.navy, fontWeight: '900', letterSpacing: -0.8, marginTop: 5, marginBottom: 16 },
  featureGrid: { marginBottom: 6 },
  featureCard: { minHeight: 170 },
  featureTitle: { color: colors.navy, fontSize: 18, fontWeight: '900', marginTop: 13, marginBottom: 6 },
  featureText: { color: colors.muted, fontSize: 14, lineHeight: 21 },
});
