import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { colors } from '../theme';

export default function CityMapView({ url, title, onError }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <View style={styles.frame}>
      <iframe src={url} title={title} onLoad={() => setLoaded(true)} onError={onError} sandbox="allow-scripts allow-same-origin" style={{ width: '100%', height: '100%', border: 0 }} />
      {!loaded && <View style={styles.loading}><ActivityIndicator color={colors.blue} accessibilityLabel="Loading map" /></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1 },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bluePale },
});
