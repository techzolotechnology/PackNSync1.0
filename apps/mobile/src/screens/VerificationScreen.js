import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import AadhaarMaskEditor from '../../../../shared/AadhaarMaskEditor';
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
  const [withdrawType, setWithdrawType] = useState('');
  const [consent, setConsent] = useState(false);
  const [aadhaarAssets, setAadhaarAssets] = useState({});
  const [aadhaarMasks, setAadhaarMasks] = useState({});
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

  const selectAadhaar = async (type, camera) => {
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
      setAadhaarAssets((old) => ({ ...old, [type]: asset }));
      setAadhaarMasks((old) => ({ ...old, [type]: [] }));
    } catch (err) { setError(err.message); }
  };

  const submitAadhaar = async (type) => {
    const asset = aadhaarAssets[type];
    const masks = aadhaarMasks[type] || [];
    if (!asset || masks.length < 2) return setError('Add separate black masks over the Aadhaar number and QR code.');
    setError(''); setMessage(''); setBusy(type);
    try {
      const form = new FormData();
      form.append('documentType', type);
      form.append('consent', 'true');
      form.append('redactionMasks', JSON.stringify(masks));
      const name = asset.fileName || 'aadhaar.jpg';
      if (Platform.OS === 'web') form.append('document', await (await fetch(asset.uri)).blob(), name);
      else form.append('document', { uri: asset.uri, name, type: asset.mimeType || 'image/jpeg' });
      await api.upload('/verifications/submit', form);
      setMessage(`${type.replace('_', ' ')} submitted for review.`);
      setAadhaarAssets((old) => ({ ...old, [type]: null }));
      setAadhaarMasks((old) => ({ ...old, [type]: [] }));
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };

  const withdraw = async (type) => {
    const id = state?.latestByType?.[type]?.id;
    if (!id) return;
    setBusy(`withdraw:${type}`); setError(''); setMessage('');
    try {
      const result = await api.post(`/verifications/${encodeURIComponent(id)}/withdraw`);
      setMessage(result.message || 'Submission withdrawn.');
      setWithdrawType('');
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(''); }
  };

  if (!user) return <View><PageIntro title="Identity verification" layout={layout} /><Notice>Sign in before submitting documents.</Notice><AppButton onPress={() => setTab('Account')}>Sign in</AppButton></View>;
  return <View style={styles.page}>
    <PageIntro title="Identity verification" eyebrow="TRUST & SAFETY" icon="3d-identity" layout={layout} />
    <Notice>PickAndSync staff review these photos manually. This is not government verification. Mask your Aadhaar number and QR code before uploading. Only send your own documents. Images are scheduled for deletion after a decision or after 30 days if still pending. You can withdraw any pending submission here and request deletion sooner.</Notice>
    <AppButton variant="ghost" onPress={() => Linking.openURL(`${WEBSITE_URL}/privacy-policy`)}>Read Privacy Policy</AppButton>
    <AppButton variant="ghost" icon={consent ? 'checkbox-outline' : 'square-outline'} onPress={() => setConsent(!consent)}>
      {consent ? 'I agree to document review' : 'I have read the notice and agree'}
    </AppButton>
    {!!error && <Notice tone="error">{error}</Notice>}{!!message && <Notice tone="success">{message}</Notice>}
    {DOCUMENTS.map(([type, title]) => {
      const status = state?.latestByType?.[type]?.status;
      return <Surface key={type} style={styles.document}>
        <Text style={styles.title}>{title}</Text><Text style={styles.status}>{status === 'VERIFIED' ? 'Verified' : status === 'PENDING' ? 'In review' : status === 'REJECTED' || status === 'EXPIRED' ? 'Resubmission needed' : status === 'WITHDRAWN' ? 'Withdrawn' : 'Not submitted'}</Text>
        {status === 'PENDING' && <>
          <AppButton compact variant="ghost" disabled={!!busy} onPress={() => setWithdrawType(withdrawType === type ? '' : type)}>Withdraw and delete photo</AppButton>
          {withdrawType === type && <><Notice>Stop review and request deletion of this private photo? If storage is unavailable, deletion will be retried.</Notice><View style={styles.actions}><AppButton compact variant="ghost" disabled={!!busy} onPress={() => setWithdrawType('')}>Keep submission</AppButton><AppButton compact disabled={!!busy} onPress={() => withdraw(type)}>{busy === `withdraw:${type}` ? 'Withdrawing…' : 'Confirm withdrawal'}</AppButton></View></>}
        </>}
        {status !== 'VERIFIED' && status !== 'PENDING' && <View style={styles.actions}>
          <AppButton compact variant="ghost" disabled={!!busy} onPress={() => type.startsWith('AADHAAR_') ? selectAadhaar(type, false) : submit(type, false)}>Choose photo</AppButton>
          <AppButton compact variant="ghost" disabled={!!busy} onPress={() => type.startsWith('AADHAAR_') ? selectAadhaar(type, true) : submit(type, true)}>Take photo</AppButton>
        </View>}
        {type.startsWith('AADHAAR_') && aadhaarAssets[type] && <>
          <AadhaarMaskEditor asset={aadhaarAssets[type]} masks={aadhaarMasks[type] || []} onChange={(next) => setAadhaarMasks((old) => ({ ...old, [type]: next }))} />
          <AppButton disabled={!!busy || (aadhaarMasks[type] || []).length < 2} onPress={() => submitAadhaar(type)}>{busy === type ? 'Submitting…' : 'Submit for secure masking'}</AppButton>
        </>}
      </Surface>;
    })}
    <Notice>The selected original photo is sent to our server over an encrypted connection. We apply your masks and check for visible Aadhaar numbers or QR codes in memory; only the processed image is sent to private storage. Check the full number and QR code are covered. Do not submit if you do not agree to this processing.</Notice>
    <Notice>Driving licence front and back must be approved before you rent or drive a vehicle.</Notice>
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
