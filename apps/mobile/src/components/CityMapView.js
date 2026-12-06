import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { colors } from '../theme';

export default function CityMapView({ url, title, onError }) {
  return (
    <WebView
      source={{ uri: url }}
      accessibilityLabel={title}
      style={styles.map}
      originWhitelist={['https://www.openstreetmap.org']}
      onShouldStartLoadWithRequest={({ url: requestedUrl }) => requestedUrl.startsWith('https://www.openstreetmap.org/export/embed.html?')}
      thirdPartyCookiesEnabled={false}
      setSupportMultipleWindows={false}
      nestedScrollEnabled
      startInLoadingState
      onError={onError}
      onHttpError={({ nativeEvent }) => { if (nativeEvent.url.startsWith('https://www.openstreetmap.org/export/embed.html?')) onError(); }}
      renderLoading={() => <View style={styles.loading}><ActivityIndicator color={colors.blue} accessibilityLabel="Loading map" /></View>}
    />
  );
}

const styles = StyleSheet.create({
  map: { backgroundColor: colors.bluePale },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bluePale },
});
