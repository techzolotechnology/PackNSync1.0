import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '../theme';
import { tapFeedback } from '../utils/haptics';
import { IconArt } from './iconArt';

// Account opens from the header.
const tabs = [
  { key: 'Home', label: 'Home', icon: '3d-home' },
  { key: 'Trips', label: 'Trips', icon: '3d-trips' },
  { key: 'Rentals', label: 'Rent', icon: '3d-car' },
  { key: 'Map', label: 'Map', icon: '3d-map' },
  { key: 'Bookings', label: 'Bookings', icon: '3d-bookings' },
  { key: 'Wallet', label: 'Wallet', icon: '3d-wallet' },
];

function TabButton({ tab, active, onPress, compact }) {
  const progress = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(progress, { toValue: active ? 1 : 0, useNativeDriver: true, speed: 16, bounciness: 8 }).start();
  }, [active, progress]);

  const pillScale = progress.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });
  const iconLift = progress.interpolate({ inputRange: [0, 1], outputRange: [0, -2] });

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: active }}
      onPress={() => { tapFeedback(); onPress(); }}
      style={styles.item}
    >
      <View style={styles.iconSlot}>
        <Animated.View style={[styles.pill, { opacity: progress, transform: [{ scaleX: pillScale }] }]} />
        <Animated.View style={{ transform: [{ translateY: iconLift }] }}>
          <IconArt name={tab.icon} size={compact ? 25 : 28} />
        </Animated.View>
      </View>
      <Text style={[styles.label, compact && styles.labelCompact, active && styles.labelActive]}>{tab.label}</Text>
    </Pressable>
  );
}

export default function BottomNav({ activeTab, setTab, layout }) {
  const insets = useSafeAreaInsets();
  if (layout.tablet) return null;

  return (
    <View style={[styles.nav, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {tabs.map((tab) => (
        <TabButton key={tab.key} tab={tab} active={tab.key === activeTab} compact={layout.compact} onPress={() => setTab(tab.key)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 6,
    paddingBottom: 8,
    shadowColor: colors.navy,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -5 },
    elevation: 12,
  },
  item: { flex: 1, minWidth: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  iconSlot: { width: 58, maxWidth: '100%', height: 34, alignItems: 'center', justifyContent: 'center' },
  pill: { ...StyleSheet.absoluteFillObject, borderRadius: 16, backgroundColor: '#e3f1ff' },
  label: { color: colors.subtle, fontSize: 11, fontWeight: '700', marginTop: 3, textAlign: 'center' },
  labelCompact: { fontSize: 10 },
  labelActive: { color: colors.blue, fontWeight: '900' },
});
