import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { colors } from '../theme';

export default function CityMapView({ url, title, onError }) {
  const page = url.split('?')[0];
  return (
    <WebView
      source={{ uri: url }}
      accessibilityLabel={title}
      style={styles.map}
      originWhitelist={['https://*', 'http://*']}
      onShouldStartLoadWithRequest={({ url: requestedUrl }) => requestedUrl.split('?')[0] === page}
      thirdPartyCookiesEnabled={false}
      setSupportMultipleWindows={false}
      nestedScrollEnabled
      startInLoadingState
      onError={onError}
      onHttpError={({ nativeEvent }) => { if (nativeEvent.url.split('?')[0] === page) onError(); }}
      onRenderProcessGone={() => onError?.()}
      renderLoading={() => <View style={styles.loading}><ActivityIndicator color={colors.blue} accessibilityLabel="Loading map" /></View>}
    />
  );
}

const styles = StyleSheet.create({
  map: { backgroundColor: colors.bluePale },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bluePale },
});
