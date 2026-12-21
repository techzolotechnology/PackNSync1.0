import { useEffect, useRef, useState } from 'react';
import { ImageBackground, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { api } from '../api';
import { Body, Button, c, Card, Field, Icon, Label, Logo, Notice, Row, Title } from '../ui';

export default function AuthScreen({ onSignedIn }) {
  const { width, fontScale } = useWindowDimensions();
  const [register, setRegister] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const scroll = useRef(null);
  const wide = width >= 800 && fontScale < 1.2 && !sent;
  useEffect(() => { if (!wait) return; const timer = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(timer); }, [wait]);
  useEffect(() => {
    const showSubscription = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event.endCoordinates?.height || 0);
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 120);
    });
    const hideSubscription = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => { showSubscription.remove(); hideSubscription.remove(); };
  }, []);
  const requestCode = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || register && !name.trim()) return setError('Enter your email address' + (register ? ' and full name.' : '.'));
    setBusy(true); setError('');
    try {
      await api.post('/auth/request-otp', { contact: email.trim().toLowerCase(), ...(register ? { isRegister: true, name: name.trim() } : {}) });
      setSent(true); setWait(60);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const verify = async () => {
    if (!/^\d{6}$/.test(code)) return setError('Enter the six-digit code from your email.');
    setBusy(true); setError('');
    try {
      const result = await api.post('/auth/verify-otp', { contact: email.trim().toLowerCase(), otpCode: code, client: 'host' });
      await api.signIn(result);
      onSignedIn(result.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, wide && styles.contentWide, width < 360 && { paddingHorizontal: 14 }, keyboardHeight > 0 && { paddingBottom: keyboardHeight + 26 }]}>
    <Row style={styles.brand}><Logo size={42} /><Label style={styles.brandText}>PickAndSync Host</Label></Row>
    <View style={[styles.columns, wide && styles.columnsWide]}>
    {!sent && <ImageBackground source={require('../../assets/travel-city-diorama.png')} resizeMode="cover" style={[styles.hero, wide && styles.panelWide]}>
      <View pointerEvents="none" style={styles.scrim} />
      <View style={styles.heroCopy}>
        <Icon name="3d-car" size={42} />
        <Title style={[styles.heroTitle, { fontSize: width < 360 ? 24 : 29 }]}>Run your rentals from one place</Title>
        <Body style={styles.heroText}>Manage your fleet, booking requests and earnings.</Body>
      </View>
    </ImageBackground>}
    <Card style={[styles.form, wide && styles.panelWide]}>
      <Title style={{ fontSize: 23, marginBottom: 7 }}>{sent ? 'Check your inbox' : register ? 'Start hosting' : 'Welcome back'}</Title>
      <Body style={{ marginBottom: 22 }}>{sent ? `We sent a sign-in code to ${email.trim()}.` : 'Use your existing PickAndSync account or create one.'}</Body>
      {error ? <Notice error>{error}</Notice> : null}
      {!sent ? <>
        {register && <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" maxLength={100} />}
        <Field label="Email address" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={254} onSubmitEditing={requestCode} />
        <Button icon="arrow-forward" onPress={requestCode} busy={busy}>Send sign-in code</Button>
        <Pressable accessibilityRole="button" onPress={() => { setRegister(!register); setError(''); }} style={{ paddingVertical: 19, alignItems: 'center' }}><Text style={{ color: c.blue, fontWeight: '600' }}>{register ? 'Already have an account? Sign in' : 'New to PickAndSync? Create an account'}</Text></Pressable>
      </> : <>
        <Field label="Six-digit email code" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} onSubmitEditing={verify} autoFocus />
        <Button icon="lock-closed-outline" onPress={verify} busy={busy}>Open my host dashboard</Button>
        <Button secondary disabled={wait > 0} busy={busy} onPress={requestCode} style={{ marginTop: 10 }}>{wait ? `Resend code in ${wait}s` : 'Resend code'}</Button>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setSent(false); setCode(''); setError(''); }} style={{ paddingVertical: 16, alignItems: 'center' }}><Text style={{ color: c.blue }}>Use a different email</Text></Pressable>
      </>}
    </Card>
    </View>
  </ScrollView></KeyboardAvoidingView>;
}
const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: 18, paddingVertical: 26, flexGrow: 1, justifyContent: 'center', maxWidth: 520, width: '100%', alignSelf: 'center' },
  contentWide: { maxWidth: 900 },
  brand: { marginBottom: 18 },
  brandText: { fontSize: 15, flexShrink: 1 },
  columns: { gap: 14 },
  columnsWide: { flexDirection: 'row', alignItems: 'stretch', gap: 18 },
  hero: { borderRadius: 21, overflow: 'hidden', backgroundColor: c.navy, justifyContent: 'center' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(9, 29, 56, 0.76)' },
  heroCopy: { padding: 20, gap: 7 },
  heroTitle: { color: c.white },
  heroText: { color: '#e0edfa' },
  form: { marginBottom: 0 },
  panelWide: { flex: 1, minWidth: 0 },
});
