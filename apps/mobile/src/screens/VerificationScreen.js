import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { api } from '../api';
import { WEBSITE_URL } from '../backendConfig';
import { colors } from '../theme';
import { AppButton, Notice, PageIntro, Surface } from '../components/ui';

const DOCUMENTS = [
  ['AADHAAR_FRONT', 'Aadhaar front'], ['AADHAAR_BACK', 'Aadhaar back'],
  ['PAN_FRONT', 'PAN front'], ['PAN_BACK', 'PAN back'],
  ['DL_FRONT', 'Driving licence front'], ['DL_BACK', 'Driving licence back'],
];

export default function VerificationScreen({ user, setTab, layout }) {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const load = useCallback(async () => {
    try { setState((await api.get('/verifications/status')).data); }
    catch (err) { setError(err.message); }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);

  const submit = async (type, camera) => {
    setError(''); setMessage('');
    if (!consent) return setError('Read the notice and agree before uploading.');
    try {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error('Camera permission is needed. You can choose a photo instead.');
      }
      const result = camera
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85 })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (asset.fileSize > 6 * 1024 * 1024) throw new Error('Choose an image smaller than 6 MB.');
      const form = new FormData();
      form.append('documentType', type);
      form.append('consent', 'true');
      const name = asset.fileName || 'document.jpg';
      if (Platform.OS === 'web') form.append('document', await (await fetch(asset.uri)).blob(), name);
      else form.append('document', { uri: asset.uri, name, type: asset.mimeType || 'image/jpeg' });
      setBusy(type);
      await api.upload('/verifications/submit', form);
      setMessage(`${type.replace('_', ' ')} submitted for review.`);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };

  if (!user) return <View><PageIntro title="Identity verification" layout={layout} /><Notice>Sign in before submitting documents.</Notice><AppButton onPress={() => setTab('Account')}>Sign in</AppButton></View>;
  return <View style={styles.page}>
    <PageIntro title="Identity verification" eyebrow="TRUST & SAFETY" icon="3d-identity" layout={layout} />
    <Notice>PickAndSync staff review these photos manually. This is not government verification. Mask your Aadhaar number and QR code before uploading. Only send your own documents. Images are scheduled for deletion after a decision or after 30 days if still pending.</Notice>
    <AppButton variant="ghost" onPress={() => Linking.openURL(`${WEBSITE_URL}/privacy-policy`)}>Read Privacy Policy</AppButton>
    <AppButton variant="ghost" icon={consent ? 'checkbox-outline' : 'square-outline'} onPress={() => setConsent(!consent)}>
      {consent ? 'I agree to document review' : 'I have read the notice and agree'}
    </AppButton>
    {!!error && <Notice tone="error">{error}</Notice>}{!!message && <Notice tone="success">{message}</Notice>}
    {DOCUMENTS.filter(([type]) => !type.startsWith('DL_')).map(([type, title]) => {
      const status = state?.latestByType?.[type]?.status;
      return <Surface key={type} style={styles.document}>
        <Text style={styles.title}>{title}</Text><Text style={styles.status}>{status === 'VERIFIED' ? 'Verified' : status === 'PENDING' ? 'In review' : status === 'REJECTED' || status === 'EXPIRED' ? 'Resubmission needed' : 'Not submitted'}</Text>
        {status !== 'VERIFIED' && status !== 'PENDING' && !type.startsWith('AADHAAR_') && <View style={styles.actions}>
          <AppButton compact variant="ghost" disabled={!!busy} onPress={() => submit(type, false)}>Choose photo</AppButton>
          <AppButton compact variant="ghost" disabled={!!busy} onPress={() => submit(type, true)}>Take photo</AppButton>
        </View>}
      </Surface>;
    })}
    <Notice>Aadhaar photo upload is temporarily disabled in this app until safe on-device masking is verified. Use the website only after masking the number and QR code.</Notice>
    <AppButton variant="ghost" onPress={() => Linking.openURL(`${WEBSITE_URL}/verify`)}>Continue securely on website</AppButton>
    <Notice>Driving licence verification is requested when you choose to rent or drive a vehicle.</Notice>
    <AppButton variant="ghost" onPress={load}>Refresh status</AppButton>
  </View>;
}

const styles = StyleSheet.create({
  page: { gap: 12, paddingBottom: 24 },
  document: { gap: 6 },
  title: { color: colors.navy, fontSize: 16, fontWeight: '800' },
  status: { color: colors.muted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
});
