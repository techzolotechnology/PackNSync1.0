import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Switch, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { api } from '../api';
import { API_URL } from '../config';
import { Badge, Body, Button, c, Card, Chips, Field, Label, Notice, Title } from '../ui';
import { trackHostAppEvent } from '../utils/growthAnalytics';

const BASE_VIEWS = [
  ['front', 'Front', 'Bumper, bonnet and headlights'], ['rear', 'Rear', 'Boot, bumper and tail lights'],
  ['left', 'Left side', 'Doors, panels and wheels'], ['right', 'Right side', 'Doors, panels and wheels'],
  ['windshield', 'Windshield', 'Full glass surface in clear light'], ['interior', 'Interior', 'Seats, dashboard and cabin'],
];
const emptyPhotos = () => BASE_VIEWS.map(([angle]) => ({ angle, url: '', condition: 'not_reported', findings: [] }));
const MAX_BASE64_LENGTH = 1398104;
const decodedBytes = value => value.length * 3 / 4 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);

function SavedImage({ item, label, onRetry }) {
  const [attempt, setAttempt] = useState(0);
  return <Image key={attempt} source={{ uri: `${API_URL}${item.url}`, headers: api.authorizationHeaders() }} accessibilityLabel={label} resizeMode="contain" onError={async () => {
    if (attempt) return;
    try { await onRetry(); setAttempt(1); } catch { /* surrounding report retry remains available */ }
  }} style={{ width: '100%', height: 190, borderRadius: 12, backgroundColor: c.white }} />;
}

export default function BookingInspectionPanel({ booking }) {
  const base = `/rentals/bookings/${encodeURIComponent(booking.id)}/inspection`;
  const [report, setReport] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stage, setStage] = useState('checkin');
  const [photos, setPhotos] = useState(emptyPhotos);
  const [step, setStep] = useState(0);
  const [odometer, setOdometer] = useState('');
  const [fuel, setFuel] = useState('');
  const [consent, setConsent] = useState(false);
  const [reason, setReason] = useState('');
  const trackedStart = useRef(false);
  const hostId = report?.host?.id;
  const renterId = report?.renter?.id;
  const partySnapshots = report?.partySnapshots || { checkin: {}, checkout: {} };
  const ownSnapshots = useMemo(() => ({
    checkin: partySnapshots.checkin?.[hostId] || (report?.checkin?.submittedBy === hostId ? report.checkin : null),
    checkout: partySnapshots.checkout?.[hostId] || (report?.checkout?.submittedBy === hostId ? report.checkout : null),
  }), [partySnapshots, hostId, report]);
  const photo = photos[step];
  const complete = photos.length === 6 && photos.every(item => Boolean(item.url) && (item.condition !== 'damage_reported' || (item.findings.length > 0 && item.findings.every(finding => finding.note.trim()))));

  const load = useCallback(async () => {
    setLoaded(false); setError('');
    try {
      const response = await api.get(base);
      setReport(response.data);
      setLoaded(true);
      if (!trackedStart.current) {
        trackedStart.current = true;
        trackHostAppEvent('inspection_started');
      }
      const own = response.data?.partySnapshots || {};
      const hasPickup = Boolean(own.checkin?.[response.data?.host?.id]);
      setStage(hasPickup && !own.checkout?.[response.data?.host?.id] ? 'checkout' : 'checkin');
    } catch (err) { setReport(null); setError(err.message); }
  }, [base]);
  useEffect(() => { load(); }, [load]);

  const updatePhoto = values => setPhotos(current => current.map(item => item.angle === photo.angle ? { ...item, ...values } : item));
  const capture = async (camera) => {
    const permission = camera ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error(`Allow ${camera ? 'camera' : 'photo library'} access to add evidence.`);
    const result = camera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 1, allowsEditing: true })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 1, allowsEditing: true });
    if (result.canceled) return;
    const asset = result.assets?.[0];
    if (!asset?.uri || asset.width < 320 || asset.height < 240) throw new Error('Choose a readable photo at least 320 × 240 pixels.');
    for (const [edge, quality] of [[1200, 0.75], [960, 0.6], [720, 0.45]]) {
      const scale = Math.min(1, edge / Math.max(asset.width, asset.height));
      const resized = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width: Math.round(asset.width * scale), height: Math.round(asset.height * scale) } }], { compress: quality, format: ImageManipulator.SaveFormat.JPEG, base64: true });
      const base64 = resized.base64 || '';
      if (base64.startsWith('/9j/') && base64.length <= MAX_BASE64_LENGTH && decodedBytes(base64) <= 1024 * 1024) {
        updatePhoto({ url: `data:image/jpeg;base64,${base64}` });
        return;
      }
    }
    throw new Error('Could not reduce this photo below 1 MB. Take another photo.');
  };

  const run = async action => {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await action(); }
    catch (err) { setError(err.message || 'Could not update inspection. Try again.'); }
    finally { setBusy(false); }
  };
  const submit = () => run(async () => {
    if (booking.status !== 'PAID' || !consent || !complete) throw new Error('Add all six photos, complete any damage notes and give consent before saving.');
    const readOdometer = odometer.trim() ? Number(odometer) : undefined;
    const readFuel = fuel.trim() ? Number(fuel) : undefined;
    if (readOdometer !== undefined && (!Number.isInteger(readOdometer) || readOdometer < 0 || readOdometer > 9999999)) throw new Error('Odometer must be a whole number from 0 to 9,999,999 km.');
    if (readFuel !== undefined && (!Number.isInteger(readFuel) || readFuel < 0 || readFuel > 100)) throw new Error('Fuel must be a whole percent from 0 to 100.');
    await api.post(`${base}/${stage}`, { images: photos, consent: true, ...(readOdometer !== undefined ? { odometer: readOdometer } : {}), ...(readFuel !== undefined ? { fuelPercent: readFuel } : {}) });
    trackHostAppEvent('inspection_evidence_submitted');
    setPhotos(emptyPhotos()); setConsent(false); setOdometer(''); setFuel(''); setStep(0);
    setNotice(`${stage === 'checkin' ? 'Pickup' : 'Return'} evidence saved.`);
    await load();
  });
  const confirm = (selectedStage, submittedBy) => run(async () => {
    const response = await api.post(`${base}/confirm`, { stage: selectedStage, submittedBy });
    const report = response.data;
    const parties = [report.renter?.id, report.host?.id].filter(Boolean);
    const complete = parties.length === 2 && ['checkin', 'checkout'].every(currentStage => parties.every(owner =>
      report.partySnapshots?.[currentStage]?.[owner]
      && report.partyConfirmations?.[currentStage]?.[owner]?.[parties.find(id => id !== owner)]));
    if (complete) trackHostAppEvent('inspection_both_sides_confirmed');
    setNotice('Your confirmation was recorded. The review does not determine charges or liability.');
    await load();
  });
  const dispute = () => run(async () => {
    if (reason.trim().length < 10) throw new Error('Explain the dispute in at least 10 characters.');
    await api.post(`${base}/dispute`, { reason: reason.trim() });
    trackHostAppEvent('inspection_dispute_opened');
    setReason(''); setNotice('Dispute submitted for human review.');
    await load();
  });

  const ownStage = ownSnapshots[stage];
  const canRecord = booking.status === 'PAID' && !ownStage && (stage === 'checkin' || ownSnapshots.checkin);
  return <Card style={{ backgroundColor: c.bg, padding: 14, gap: 10 }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
      <Label>INSPECTION · {report?.reviewStatus || 'LOADING'}</Label>
      <Button secondary disabled={busy} onPress={() => run(load)}>Refresh</Button>
    </View>
    <Body>Record pickup and return condition with the renter. Photos and confirmations document reports; they do not decide liability, fees or insurance.</Body>
    {error ? <Notice error>{error}</Notice> : null}
    {notice ? <Notice>{notice}</Notice> : null}
    {!loaded && !error ? <Body>Loading private evidence…</Body> : null}
    {loaded && <>
      <Chips selected={stage} onChange={setStage} options={[{ key: 'checkin', label: 'Pickup' }, { key: 'checkout', label: 'Return' }]} />
      {canRecord ? <View style={{ gap: 10 }}>
        <Title style={{ fontSize: 18 }}>{stage === 'checkin' ? 'Record host pickup evidence' : 'Record host return evidence'} · view {step + 1}/6</Title>
        <Body>{BASE_VIEWS[step][1]} · {BASE_VIEWS[step][2]}</Body>
        {photo.url ? <Image source={{ uri: photo.url }} accessibilityLabel={`Draft ${photo.angle} photo`} resizeMode="contain" style={{ width: '100%', height: 190, borderRadius: 12, backgroundColor: c.white }} /> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button secondary disabled={busy} onPress={() => run(() => capture(true))}>Take photo</Button>
          <Button secondary disabled={busy} onPress={() => run(() => capture(false))}>Choose photo</Button>
          <Button secondary disabled={busy || step === 0} onPress={() => setStep(index => index - 1)}>Previous</Button>
          <Button secondary disabled={busy || !photo.url || step === 5} onPress={() => setStep(index => index + 1)}>Next view</Button>
        </View>
        <Chips selected={photo.condition} onChange={condition => updatePhoto({ condition, findings: condition === 'damage_reported' ? (photo.findings.length ? photo.findings : [{ type: 'scratch', severity: 'minor', note: '' }]) : [] })} options={[{ key: 'not_reported', label: 'Skip notes' }, { key: 'no_visible_damage', label: 'No visible damage' }, { key: 'damage_reported', label: 'Report damage' }]} />
        {photo.findings.map((finding, index) => <Field key={index} label="Damage location and description" value={finding.note} onChangeText={note => updatePhoto({ findings: [{ ...finding, note }] })} multiline maxLength={500} />)}
        <Field label="Odometer (optional, whole km)" value={odometer} onChangeText={setOdometer} keyboardType="number-pad" maxLength={7} />
        <Field label="Fuel (optional, whole percent)" value={fuel} onChangeText={setFuel} keyboardType="number-pad" maxLength={3} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Switch value={consent} onValueChange={setConsent} disabled={busy} accessibilityLabel="Consent to store this booking evidence" /><Body>I consent to storing these photos and condition notes for this booking.</Body></View>
        <Body>{photos.filter(item => item.url).length}/6 photos ready. Every view is required.</Body>
        <Button busy={busy} disabled={!consent || !complete} onPress={submit}>Save host {stage === 'checkin' ? 'pickup' : 'return'} evidence</Button>
      </View> : <Body>{stage === 'checkout' && !ownSnapshots.checkin ? 'Record your pickup evidence before recording the return.' : ownStage ? 'Your evidence for this stage is saved and cannot be replaced. Use the dispute action if something needs review.' : 'This booking is not available for inspection yet.'}</Body>}

      {['checkin', 'checkout'].map(selectedStage => {
        const entries = Object.entries(partySnapshots[selectedStage] || {});
        return entries.length ? <View key={selectedStage} style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderColor: c.line }}>
          <Title style={{ fontSize: 18 }}>{selectedStage === 'checkin' ? 'Pickup' : 'Return'} evidence</Title>
          {entries.map(([submittedBy, snapshot]) => {
            const isHost = submittedBy === hostId;
            const ownerName = isHost ? report.host?.name || 'Host' : report.renter?.name || 'Renter';
            const acknowledged = Boolean(report.partyConfirmations?.[selectedStage]?.[submittedBy]?.[isHost ? renterId : hostId]);
            return <View key={submittedBy} style={{ gap: 8, padding: 10, borderRadius: 12, backgroundColor: c.white }}>
              <Title style={{ fontSize: 16 }}>{ownerName} report</Title>
              {(snapshot.images || []).map(image => <View key={image.id} style={{ gap: 5 }}>
                <Label>{image.angle} · {image.condition === 'damage_reported' ? 'Damage reported' : image.condition === 'no_visible_damage' ? 'No visible damage reported' : 'Notes skipped'}</Label>
                {image.url ? <SavedImage item={image} label={`${ownerName} ${image.angle}`} onRetry={() => api.get(base)} /> : null}
                {(image.damages || image.findings || []).map((finding, index) => <Body key={index}>{finding.type} · {finding.severity}: {finding.note}</Body>)}
              </View>)}
              {snapshot.odometer != null || snapshot.fuelPercent != null ? <Body>{snapshot.odometer != null ? `${snapshot.odometer.toLocaleString('en-IN')} km` : ''}{snapshot.odometer != null && snapshot.fuelPercent != null ? ' · ' : ''}{snapshot.fuelPercent != null ? `${snapshot.fuelPercent}% fuel` : ''}</Body> : null}
              {isHost ? <Badge tone="blue">Your evidence</Badge> : acknowledged
                ? <Badge tone="green">You confirmed this evidence</Badge>
                : <Button secondary busy={busy} onPress={() => confirm(selectedStage, submittedBy)}>Confirm renter’s {selectedStage === 'checkin' ? 'pickup' : 'return'} evidence</Button>}
            </View>;
          })}
        </View> : null;
      })}
      {Object.keys(partySnapshots.checkin || {}).length || Object.keys(partySnapshots.checkout || {}).length ? <View style={{ gap: 8 }}>
        <Field label="Dispute reason (at least 10 characters)" value={reason} onChangeText={setReason} multiline maxLength={2000} />
        <Button danger disabled={busy || reason.trim().length < 10} onPress={dispute}>Submit dispute for human review</Button>
      </View> : <Body>No inspection evidence has been submitted yet.</Body>}
    </>}
  </Card>;
}
