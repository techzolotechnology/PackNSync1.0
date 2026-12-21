import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AadhaarMaskEditor from '../../../../shared/AadhaarMaskEditor';
import { api } from '../api';
import { choosePhoto, upload } from '../photos';
import { useHost } from '../data';
import { Badge, Body, Button, c, Card, DetailSummary, Field, Label, Notice, PageIntro, Row, Section, Sheet, WebsiteButton } from '../ui';

export default function AccountScreen({ user, updateUser, onSignOut, layout }) {
  const { resources, refresh } = useHost();
  const verification = resources.verification?.data;
  const [name, setName] = useState(user.name || '');
  const [city, setCity] = useState(user.city || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [signOut, setSignOut] = useState(false);
  const [consent, setConsent] = useState(false);
  const [uploading, setUploading] = useState('');
  const [withdrawType, setWithdrawType] = useState('');
  const [aadhaarAssets, setAadhaarAssets] = useState({});
  const [aadhaarMasks, setAadhaarMasks] = useState({});
  const submitDocument = async (type, camera) => {
    setError(''); setMessage('');
    if (!consent) return setError('Read the document notice and agree before uploading.');
    try {
      const photo = await choosePhoto(camera, 'verification');
      if (!photo) return;
      setUploading(type);
      await upload('/verifications/submit', 'document', photo, { documentType: type, consent: 'true' });
      setMessage('Document submitted for review.');
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setUploading(''); }
  };
  const selectAadhaar = async (type, camera) => {
    setError(''); setMessage('');
    if (!consent) return setError('Read the document notice and agree before uploading.');
    try {
      const photo = await choosePhoto(camera, 'verification');
      if (!photo) return;
      setAadhaarAssets((old) => ({ ...old, [type]: photo }));
      setAadhaarMasks((old) => ({ ...old, [type]: [] }));
    } catch (err) { setError(err.message); }
  };
  const submitAadhaar = async (type) => {
    const photo = aadhaarAssets[type];
    const masks = aadhaarMasks[type] || [];
    if (!photo || masks.length < 2) return setError('Add separate black masks over the Aadhaar number and QR code.');
    setError(''); setMessage(''); setUploading(type);
    try {
      await upload('/verifications/submit', 'document', photo, { documentType: type, consent: 'true', redactionMasks: JSON.stringify(masks) });
      setMessage('Document submitted for review.');
      setAadhaarAssets((old) => ({ ...old, [type]: null }));
      setAadhaarMasks((old) => ({ ...old, [type]: [] }));
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setUploading(''); }
  };
  const withdrawDocument = async (type) => {
    const id = verification?.latestByType?.[type]?.id;
    if (!id) return;
    setUploading(`withdraw:${type}`); setError(''); setMessage('');
    try {
      const result = await api.post(`/verifications/${encodeURIComponent(id)}/withdraw`);
      setMessage(result.message || 'Submission withdrawn.');
      setWithdrawType('');
      await refresh();
    } catch (err) { setError(err.message); }
    finally { setUploading(''); }
  };
  const save = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      if (!name.trim()) throw new Error('Enter your name.');
      await api.put(`/users/${user.id}`, { name: name.trim(), city: city.trim() });
      updateUser({ ...user, name: name.trim(), city: city.trim() });
      setMessage('Profile updated.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <View>
    <PageIntro title="Host account" icon="3d-identity" layout={layout} />
    <DetailSummary icon="person-outline" title={user.name || 'Your profile'} detail={user.email} />
    <View style={layout.tablet && styles.columns}>
      <View style={styles.column}>
        <Section title="Identity verification" />
        <Card>
          <Badge tone={verification?.isFullyVerified ? 'green' : 'amber'}>{verification?.isFullyVerified ? 'Identity verified' : 'Action needed'}</Badge>
          {[['Aadhaar front','AADHAAR_FRONT'],['Aadhaar back','AADHAAR_BACK'],['PAN front','PAN_FRONT'],['PAN back','PAN_BACK']].map(([label, type]) => {
            const status = resources.verification?.error ? 'Unavailable' : (verificationLabels[verification?.latestByType?.[type]?.status] || 'Not submitted');
            return <View key={type} style={styles.document}><Row style={styles.documentHeading}><Label>{label}</Label><Body style={styles.status}>{status}</Body></Row>{verification?.latestByType?.[type]?.status === 'PENDING' && <><Button secondary disabled={!!uploading} onPress={() => setWithdrawType(withdrawType === type ? '' : type)}>Withdraw and delete photo</Button>{withdrawType === type && <><Notice>Stop review and request deletion of this private photo? If storage is unavailable, deletion will be retried.</Notice><Row style={styles.documentActions}><Button secondary disabled={!!uploading} onPress={() => setWithdrawType('')}>Keep submission</Button><Button danger busy={uploading === `withdraw:${type}`} disabled={!!uploading} onPress={() => withdrawDocument(type)}>Confirm withdrawal</Button></Row></>}</>}{!['VERIFIED', 'PENDING'].includes(verification?.latestByType?.[type]?.status) && <Row style={styles.documentActions}><Button secondary disabled={!!uploading} onPress={() => type.startsWith('AADHAAR_') ? selectAadhaar(type, false) : submitDocument(type, false)}>Choose photo</Button><Button secondary disabled={!!uploading} onPress={() => type.startsWith('AADHAAR_') ? selectAadhaar(type, true) : submitDocument(type, true)}>Take photo</Button></Row>}{type.startsWith('AADHAAR_') && aadhaarAssets[type] && <><AadhaarMaskEditor asset={aadhaarAssets[type]} masks={aadhaarMasks[type] || []} onChange={(next) => setAadhaarMasks((old) => ({ ...old, [type]: next }))} /><Button disabled={!!uploading || (aadhaarMasks[type] || []).length < 2} busy={uploading === type} onPress={() => submitAadhaar(type)}>Submit for secure masking</Button></>}</View>;
          })}
          {verification?.isDriverVerified === false && <Body style={styles.verifyCopy}>Driving licence verification is requested when you choose to rent or drive a vehicle.</Body>}
          {!verification?.isFullyVerified && <><Body style={styles.verifyCopy}>The selected original Aadhaar photo is sent to our server over an encrypted connection. We apply your masks and check for visible numbers or QR codes in memory; only the processed image is sent to private storage. Check that the full number and QR code are covered. Do not submit if you do not agree to this processing.</Body><Body style={styles.verifyCopy}>PickAndSync staff review these photos manually; this is not government verification. Only submit your own documents. Images are scheduled for deletion after review or after 30 days pending. You can withdraw a pending submission here and request deletion sooner.</Body><WebsiteButton path="/privacy-policy">Read Privacy Policy</WebsiteButton><Button secondary icon={consent ? 'checkbox-outline' : 'square-outline'} onPress={() => setConsent(!consent)}>{consent ? 'I agree to document review' : 'I have read the notice and agree'}</Button></>}
          {message ? <Notice>{message}</Notice> : null}{error ? <Notice error>{error}</Notice> : null}
          <Button secondary icon="refresh-outline" onPress={refresh} style={styles.refresh}>Refresh status</Button>
        </Card>
      </View>
      <View style={styles.column}>
        <Section title="Profile details" />
        {message ? <Notice>{message}</Notice> : null}{error ? <Notice error>{error}</Notice> : null}
        <Card><Field label="Your name" value={name} onChangeText={setName} maxLength={100} /><Field label="City" value={city} onChangeText={setCity} maxLength={100} /><Button busy={busy} onPress={save}>Save profile</Button></Card>
      </View>
    </View>
    <Section title="Help & policies" />
    <Card style={styles.links}><WebsiteButton path="/reports/new" icon="flag-outline">Report a problem</WebsiteButton><WebsiteButton path="/terms" icon="document-text-outline">Terms & conditions</WebsiteButton><WebsiteButton path="/privacy-policy" icon="shield-checkmark-outline">Privacy policy</WebsiteButton></Card>
    <Button secondary danger icon="log-out-outline" onPress={() => setSignOut(true)}>Sign out</Button>
    <Sheet visible={signOut} title="Sign out of the host app?" onClose={() => setSignOut(false)}><DetailSummary icon="log-out-outline" title="End this session" detail="You can sign in again with a code sent to your email." /><Button danger onPress={onSignOut}>Sign out</Button></Sheet>
  </View>;
}
const verificationLabels = { VERIFIED: 'Verified', PENDING: 'In review', REJECTED: 'Resubmission needed', EXPIRED: 'Resubmission needed', WITHDRAWN: 'Withdrawn' };
const styles = StyleSheet.create({
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  column: { flex: 1, minWidth: 0 },
  document: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.line },
  documentHeading: { flexWrap: 'wrap', justifyContent: 'space-between' },
  documentActions: { flexWrap: 'wrap', marginTop: 8, gap: 8 },
  status: { flexShrink: 1 },
  verifyCopy: { marginVertical: 14 },
  refresh: { marginTop: 12 },
  links: { gap: 9 },
});
