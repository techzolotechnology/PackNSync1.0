import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Keyboard, KeyboardAvoidingView, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import OfferPopup from '../shared/OfferPopup';
import AnimatedSplash from './components/AnimatedSplash';
import AppHeader from './src/components/AppHeader';
import BottomNav from './src/components/BottomNav';
import { api } from './src/api';
import { loadRefreshToken, saveRefreshToken } from './src/session';
import { addNotificationResponseListener, registerForPush } from './src/push';
import { AccountScreen, BookingsScreen, GuestSplitterScreen, HomeScreen, MapScreen, RentalsScreen, TripsScreen, VerificationScreen, WalletScreen } from './src/screens';
import { colors, createLayout } from './src/theme';
import { readAppLink, shouldSuppressLaunchOffers } from './src/deepLinks.mjs';

const screens = {
  Home: HomeScreen,
  Trips: TripsScreen,
  Rentals: RentalsScreen,
  Map: MapScreen,
  Bookings: BookingsScreen,
  Wallet: WalletScreen,
  Account: AccountScreen,
  Split: GuestSplitterScreen,
  Verification: VerificationScreen,
};
const signedInScreens = ['Bookings', 'Wallet', 'Account'];

export default function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}

function AppContent() {
  const { width, height, fontScale } = useWindowDimensions();
  const layout = useMemo(() => createLayout(width, height, fontScale), [width, height, fontScale]);
  const [tab, setTabState] = useState('Home');
  const [pickupCity, setPickupCity] = useState('');
  const [user, setUser] = useState(null);
  const [restoring, setRestoring] = useState(true);
  const [booted, setBooted] = useState(false);
  const finishBoot = useCallback(() => setBooted(true), []);
  const [deepLinkOrderId, setDeepLinkOrderId] = useState(null);
  const [sharedTripLink, setSharedTripLink] = useState(null);
  const [initialLinkResolved, setInitialLinkResolved] = useState(false);
  const [splitDraft, setSplitDraft] = useState(null);
  const tabRef = useRef('Home');
  const history = useRef([]);
  const scrollRef = useRef(null);
  const userRef = useRef(null);
  userRef.current = user;

  const setTab = useCallback((next, rentalPickup = '') => {
    if (!screens[next]) return;
    // Tapping the tab you are on scrolls back to the top.
    if (next === tabRef.current) {
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }
    if (next === 'Rentals') setPickupCity(rentalPickup);
    history.current = [...history.current.slice(-19), tabRef.current];
    tabRef.current = next;
    setTabState(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);

  const goBack = useCallback(() => {
    const previous = history.current.pop();
    if (!previous) return false;
    tabRef.current = previous;
    setTabState(previous);
    return true;
  }, []);

  // Android back goes to the previous screen, then leaves the app.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => sub.remove();
  }, [goBack]);

  // Keep sign-in and OTP fields above the Android keyboard on compact screens.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (tabRef.current === 'Account') {
        requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
      }
    });
    return () => sub.remove();
  }, []);

  // Stay signed in: the refresh token lives in secure storage and is swapped on every refresh.
  // One attempt at a time: two refreshes with the same token would end the session.
  const restoring$ = useRef(null);
  const restoreSession = useCallback(() => {
    if (!restoring$.current) {
      restoring$.current = (async () => {
        const saved = await loadRefreshToken();
        if (!saved || userRef.current) return;
        try {
          const restored = await api.restore(saved);
          if (restored) setUser(restored);
        } catch {
          // Signed out elsewhere (the saved token is already cleared) or offline (kept for later).
        }
      })().finally(() => { restoring$.current = null; });
    }
    return restoring$.current;
  }, []);

  useEffect(() => {
    api.onRefreshTokenChange(saveRefreshToken);
    api.onSessionEnd(() => setUser(null));
    restoreSession().finally(() => setRestoring(false));
    // Opened offline? Try again whenever the app comes back to the front.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !userRef.current) restoreSession();
    });
    return () => sub.remove();
  }, [restoreSession]);

  useEffect(() => {
    let active = true;
    const open = (url) => {
      if (!active) return;
      const link = readAppLink(url);
      if (!link) return;
      setTab(link.screen);
      if (link.screen === 'Wallet') setDeepLinkOrderId(link.orderId);
      if (link.screen === 'Trips' && link.tripId) setSharedTripLink({ tripId: link.tripId, inviteCode: link.inviteCode });
    };
    Linking.getInitialURL().then(open).catch(() => {}).finally(() => { if (active) setInitialLinkResolved(true); });
    const sub = Linking.addEventListener('url', ({ url }) => open(url));
    return () => { active = false; sub.remove(); };
  }, [setTab]);

  // Each screen opens with a short fade and lift.
  const enter = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 240, useNativeDriver: true }).start();
  }, [tab, enter]);

  // Pull to refresh: a screen with data hands over its reload function. The control stays mounted
  // and is only switched on or off — adding or removing it re-creates the scroll view and wipes the screen.
  const refresher = useRef(null);
  const [canRefresh, setCanRefresh] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const registerRefresh = useCallback((fn) => {
    refresher.current = fn;
    setCanRefresh(true);
    return () => {
      if (refresher.current !== fn) return;
      refresher.current = null;
      setCanRefresh(false);
    };
  }, []);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresher.current?.();
    } catch {
      // The screen shows its own error.
    } finally {
      setRefreshing(false);
    }
  }, []);

  // Register this device for push once signed in; tapping a notification opens the right tab.
  useEffect(() => {
    if (user) registerForPush();
  }, [user]);
  useEffect(() => addNotificationResponseListener((nextTab) => setTab(nextTab)), [setTab]);

  const clearDeepLink = useCallback(() => setDeepLinkOrderId(null), []);
  const clearSharedTripLink = useCallback(() => setSharedTripLink(null), []);
  const Screen = screens[tab];
  const navigationTab = tab === 'Split' ? history.current.at(-1) ?? 'Home' : tab;
  const waitingForSession = restoring && !user && signedInScreens.includes(tab);

  if (!booted) return <AnimatedSplash onDone={finishBoot} />;

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={styles.skyGlow} />
        <View style={styles.roadLoop} />
        <View style={styles.routeMarker} />
      </View>
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <StatusBar style="dark" />
        <AppHeader activeTab={navigationTab} setTab={setTab} layout={layout} user={user} />
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            ref={scrollRef}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
            refreshControl={<RefreshControl enabled={canRefresh} refreshing={refreshing} onRefresh={onRefresh} colors={[colors.blue]} tintColor={colors.blue} />}
          >
            <Animated.View
              style={[
                styles.content,
                { maxWidth: layout.contentMaxWidth, paddingHorizontal: layout.gutter, paddingTop: layout.sectionGap, paddingBottom: layout.tablet ? 42 : 28 },
                { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] },
              ]}
            >
              {waitingForSession ? (
                <View style={styles.waiting}>
                  <ActivityIndicator color={colors.blue} size="large" />
                  <Text style={styles.waitingText}>Signing you in…</Text>
                </View>
              ) : (
                <Screen
                  user={user}
                  setUser={setUser}
                  setTab={setTab}
                  layout={layout}
                  initialPickupCity={pickupCity}
                  onChoosePickup={(city) => setTab('Rentals', city)}
                  deepLinkOrderId={deepLinkOrderId}
                  clearDeepLink={clearDeepLink}
                  sharedTripLink={tab === 'Trips' ? sharedTripLink : null}
                  clearSharedTripLink={clearSharedTripLink}
                  registerRefresh={registerRefresh}
                  {...(tab === 'Split' && { splitDraft, setSplitDraft, goBack })}
                />
              )}
            </Animated.View>
          </ScrollView>
        </KeyboardAvoidingView>
        <BottomNav activeTab={navigationTab} setTab={setTab} layout={layout} />
        <OfferPopup api={api} ready={!restoring} userId={user?.id} onSignIn={() => setTab('Account')}
          suppress={shouldSuppressLaunchOffers(initialLinkResolved, sharedTripLink || deepLinkOrderId)} />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bluePale, overflow: 'hidden' },
  safeArea: { flex: 1, backgroundColor: 'transparent' },
  skyGlow: { position: 'absolute', top: -170, right: -120, width: 360, height: 360, borderRadius: 180, backgroundColor: 'rgba(255,255,255,0.72)' },
  roadLoop: { position: 'absolute', left: -180, bottom: 70, width: 430, height: 230, borderRadius: 180, borderWidth: 22, borderColor: 'rgba(0,123,255,0.035)', transform: [{ rotate: '-18deg' }] },
  routeMarker: { position: 'absolute', left: 48, bottom: 156, width: 18, height: 18, borderRadius: 9, backgroundColor: 'rgba(255,200,75,0.5)', borderWidth: 4, borderColor: 'rgba(255,255,255,0.82)' },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  content: { width: '100%', alignSelf: 'center' },
  waiting: { alignItems: 'center', paddingVertical: 60, gap: 12 },
  waitingText: { color: colors.muted, fontWeight: '700' },
});
