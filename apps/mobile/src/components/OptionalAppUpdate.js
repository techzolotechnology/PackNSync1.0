import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Application from 'expo-application';
import { availableUpdate, RELEASE_MANIFEST_URL, STORE_APPS } from '../../../../shared/mobileUpdate.mjs';

/** Optional, nonblocking. Never redirects, auto-installs, or prevents existing workflows. */
export default function OptionalAppUpdate({ app }) {
  const [update, setUpdate] = useState(null);
  useEffect(() => {
    if (Platform.OS !== 'android' || Application.applicationId !== STORE_APPS[app]) return;
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    (async () => {
      try {
        const res = await fetch(RELEASE_MANIFEST_URL, { signal: controller.signal, cache: 'no-store' });
        if (!res.ok) return;
        const candidate = availableUpdate(await res.json(), app, Application.applicationId, Application.nativeBuildVersion);
        if (active && candidate) setUpdate(candidate);
      } catch {
        // Offline, invalid response, or no update: quietly continue using the installed app.
      } finally { clearTimeout(timer); }
    })();
    return () => { active = false; clearTimeout(timer); controller.abort(); };
  }, [app]);
  if (!update) return null;
  return (
    <View accessibilityRole="alert" style={styles.banner}>
      <View style={styles.copy}>
        <Text style={styles.title}>Update available</Text>
        <Text style={styles.description}>Get the latest version on Google Play.</Text>
      </View>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel="Later" onPress={() => setUpdate(null)} style={styles.button}>
          <Text style={styles.later}>Later</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Google Play to update" onPress={() => Linking.openURL(update.playUrl).catch(() => {})} style={[styles.button, styles.primary]}>
          <Text style={styles.update}>Update</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#eaf3ff', borderBottomWidth: 1, borderBottomColor: '#cee1f5', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  copy: { flexGrow: 1, flexShrink: 1, minWidth: 140 },
  title: { color: '#10283f', fontSize: 14, fontWeight: '800' },
  description: { color: '#51677e', fontSize: 12, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  button: { minHeight: 44, minWidth: 60, paddingHorizontal: 9, justifyContent: 'center', alignItems: 'center', borderRadius: 10 },
  primary: { backgroundColor: '#005ecb' },
  later: { color: '#005ecb', fontSize: 13, fontWeight: '700' },
  update: { color: '#fff', fontSize: 13, fontWeight: '800' },
});