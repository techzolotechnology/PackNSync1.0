import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View, Image } from 'react-native';
import { aadhaarMaskFromDrag, imageContentBounds } from './aadhaarMaskGeometry.mjs';

export default function AadhaarMaskEditor({ asset, masks, onChange }) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [image, setImage] = useState({ width: asset.width || 0, height: asset.height || 0 });
  const [draft, setDraft] = useState(null);
  const start = useRef(null);
  const latest = useRef({ masks, onChange });
  latest.current = { masks, onChange };
  const bounds = imageContentBounds(frame, image);
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      const point = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
      start.current = bounds && point.x >= bounds.left && point.x <= bounds.left + bounds.width && point.y >= bounds.top && point.y <= bounds.top + bounds.height ? point : null;
      setDraft(start.current ? { left: start.current.x, top: start.current.y, width: 0, height: 0 } : null);
    },
    onPanResponderMove: (event) => {
      if (!start.current) return;
      const x = event.nativeEvent.locationX;
      const y = event.nativeEvent.locationY;
      setDraft({ left: Math.min(start.current.x, x), top: Math.min(start.current.y, y), width: Math.abs(x - start.current.x), height: Math.abs(y - start.current.y) });
    },
    onPanResponderRelease: (event) => {
      if (start.current && latest.current.masks.length < 8) {
        const mask = aadhaarMaskFromDrag(start.current, { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY }, bounds);
        if (mask) latest.current.onChange([...latest.current.masks, mask]);
      }
      start.current = null;
      setDraft(null);
    },
    onPanResponderTerminate: () => { start.current = null; setDraft(null); },
  }), [bounds, asset]);

  return <View style={styles.editor}>
    <Text style={styles.instructions}>Drag over the full Aadhaar number first, then the QR code. Black boxes are applied again by our server before private storage.</Text>
    <View style={styles.frame} onLayout={(event) => setFrame(event.nativeEvent.layout)}>
      <Image source={{ uri: asset.uri }} resizeMode="contain" style={StyleSheet.absoluteFill} onLoad={(event) => {
        const size = event.nativeEvent.source || {};
        if (size.width && size.height) setImage({ width: size.width, height: size.height });
      }} />
      {bounds && masks.map((mask, index) => <View key={`${index}-${mask.x}-${mask.y}`} pointerEvents="none" style={[styles.mask, { left: bounds.left + mask.x * bounds.width, top: bounds.top + mask.y * bounds.height, width: mask.width * bounds.width, height: mask.height * bounds.height }]} />)}
      {bounds && draft && <View pointerEvents="none" style={[styles.mask, { left: draft.left, top: draft.top, width: draft.width, height: draft.height }]} />}
      <View style={StyleSheet.absoluteFill} {...responder.panHandlers} />
    </View>
    <Text accessibilityLiveRegion="polite" style={styles.count}>{masks.length}/2 required areas covered{masks.length > 2 ? ` · ${masks.length - 2} extra` : ''}</Text>
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" disabled={!masks.length} onPress={() => onChange(masks.slice(0, -1))} style={styles.action}><Text style={styles.actionText}>Undo last mask</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={!masks.length} onPress={() => onChange([])} style={styles.action}><Text style={styles.actionText}>Clear masks</Text></Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  editor: { gap: 8, marginTop: 10 },
  instructions: { color: '#526b80', fontSize: 13, lineHeight: 19 },
  frame: { height: 260, width: '100%', overflow: 'hidden', borderRadius: 12, borderWidth: 1, borderColor: '#b7dcf7', backgroundColor: '#0b2744', position: 'relative' },
  mask: { position: 'absolute', backgroundColor: '#000000', borderWidth: 2, borderColor: '#ffffff' },
  count: { color: '#0b2744', fontWeight: '700', fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#edf6ff' },
  actionText: { color: '#0052ad', fontWeight: '700' },
});
