import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import './VerificationPage.css';
import { vehiclesApi, verificationsApi } from '../api/index.js';

const DOCUMENTS = [
    { type: 'AADHAAR', title: 'Aadhaar', description: 'Front and back are required for account verification.' },
    { type: 'PAN', title: 'PAN card', description: 'Front and back are required for account verification.' },
    { type: 'DL', title: 'Driving licence', description: 'Required before booking a self-drive vehicle.' },
    { type: 'RC', title: 'Vehicle registration certificate', description: 'Required for each road vehicle you host.' },
];
const statusLabel = (value) => ({ VERIFIED: 'Verified', PENDING: 'In review', REJECTED: 'Resubmit' })[value] || 'Needed';

export default function VerificationPage() {
    const [searchParams] = useSearchParams();
    const [status, setStatus] = useState(null);
    const [vehicles, setVehicles] = useState([]);
    const [files, setFiles] = useState({});
    const [vehicleId, setVehicleId] = useState(() => searchParams.get('vehicleId') || '');
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');

    const refresh = useCallback(async () => {
        setLoading(true);
        setLoadError('');
        try {
            const [verificationResponse, vehicleResponse] = await Promise.all([
                verificationsApi.getStatus(),
                vehiclesApi.getMine().catch(() => ({ data: { data: [] } })),
            ]);
            setStatus(verificationResponse.data.data);
            setVehicles(vehicleResponse.data.data || []);
        } catch (error) {
            setLoadError(error.response?.data?.message || 'Unable to load verification status.');
        } finally {
            setLoading(false);
        }
    }, []);
    useEffect(() => { refresh(); }, [refresh]);

    const submit = async (type) => {
        const selected = files[type] || {};
        if (!selected.front || !selected.back) return toast.error('Choose both the front and back images.');
        if (type === 'RC' && (!vehicleId || (selected.photos || []).length < 3)) {
            return toast.error('Choose a vehicle and at least three vehicle photos.');
        }
        if (!consent) return toast.error('Please accept the document review notice first.');
        setBusy(true);
        try {
            const policyResponse = await verificationsApi.getPolicyStatus();
            if (!policyResponse.data.data.status.KYC_DOCUMENTS) await verificationsApi.acceptPolicy('KYC_DOCUMENTS');
            const response = await verificationsApi.submitDocuments(type, selected.front, selected.back, type === 'RC' ? vehicleId : null, selected.photos || []);
            toast.success(response.data.message || 'Documents sent for review.');
            setFiles((current) => ({ ...current, [type]: {} }));
            setConsent(false);
            await refresh();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Unable to submit these documents.');
        } finally {
            setBusy(false);
        }
    };

    const setFile = (type, key, value) => setFiles((current) => ({
        ...current,
        [type]: { ...current[type], [key]: value },
    }));
    const accountVerified = status?.isFullyVerified;
    const requiredDone = ['AADHAAR', 'PAN'].filter((type) => status?.latestByType?.[type]?.status === 'VERIFIED').length;

    return (
        <div className="verify-page page-enter">
            <div className="verify-glow" aria-hidden="true" />
            <main className="verify-shell">
                <header className="verify-hero">
                    <p className="verify-kicker">Trust & safety</p>
                    <div className="verify-hero-top">
                        <h1 className="font-display">Verify your documents</h1>
                        <span className={`verify-chip ${accountVerified ? 'tone-ok' : 'tone-warn'}`}>{accountVerified ? 'Account verified' : 'Review required'}</span>
                    </div>
                    <p>Upload clear images for PickAndSync’s review team. Cashfree is not used for document verification.</p>
                    <div className="verify-progress"><div className="verify-progress-track"><div className="verify-progress-fill" style={{ width: `${requiredDone * 50}%` }} /></div><span>{requiredDone} of 2 account documents verified</span></div>
                </header>

                {loading && <section className="verify-panel" role="status">Loading your verification status…</section>}
                {loadError && <section className="verify-panel"><p role="alert">{loadError}</p><button className="btn btn-primary" type="button" onClick={refresh}>Try again</button></section>}

                <section className="verify-panel verify-panel-secondary">
                    <div className="verify-panel-head">
                        <h2>Private document review</h2>
                        <p>Images are used only to review identity, driving eligibility, or vehicle ownership. Access is limited to authorized reviewers and the private files are removed after a review decision. You may contact support to ask about available alternatives.</p>
                    </div>
                    <label className="verify-consent"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I consent to PickAndSync reviewing the documents I submit for the purpose shown above.</label>
                </section>

                {!loading && !loadError && DOCUMENTS.map(({ type, title, description }) => {
                    const record = status?.latestByType?.[type];
                    const locked = record?.status === 'VERIFIED' || record?.status === 'PENDING';
                    const selected = files[type] || {};
                    return (
                        <section className="verify-panel" key={type}>
                            <div className="verify-panel-head">
                                <div className="verify-hero-top"><h2>{title}</h2><span className={`verify-pill ${record?.status === 'VERIFIED' ? 'tone-ok' : record?.status === 'PENDING' ? 'tone-warn' : record?.status === 'REJECTED' ? 'tone-bad' : 'tone-mute'}`}>{statusLabel(record?.status)}</span></div>
                                <p>{description}{type === 'RC' && ' Select the vehicle and include at least three clear vehicle photos, including its number plate.'}</p>
                                {record?.rejectionReason && <p role="alert">Review note: {record.rejectionReason}</p>}
                            </div>
                            {!locked && <>
                                {type === 'RC' && <label className="verify-field">Your vehicle<select value={vehicleId} onChange={(event) => setVehicleId(event.target.value)}><option value="">Choose a vehicle</option>{vehicles.filter((vehicle) => vehicle.type !== 'HELICOPTER').map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.make} {vehicle.model} · {vehicle.licensePlate}</option>)}</select></label>}
                                <div className="verify-upload-grid">
                                    {['front', 'back'].map((side) => <label className="verify-file" key={side}>{side === 'front' ? 'Front image' : 'Back image'}<span className="verify-file-box">{selected[side]?.name || 'Capture or choose JPG, PNG, or WEBP (up to 6 MB)'}</span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setFile(type, side, event.target.files?.[0] || null)} /></label>)}
                                </div>
                                {type === 'RC' && <label className="verify-file">Vehicle photos (choose at least 3)<span className="verify-file-box">{selected.photos?.length ? `${selected.photos.length} photos selected` : 'Choose photos showing the vehicle and number plate'}</span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple onChange={(event) => setFile(type, 'photos', Array.from(event.target.files || []).slice(0, 8))} /></label>}
                                <button type="button" className="btn btn-primary verify-primary-btn" disabled={loading || busy || !consent} onClick={() => submit(type)}>{busy ? 'Submitting securely…' : `Submit ${title} for review`}</button>
                            </>}
                        </section>
                    );
                })}

                <p className="verify-foot">Documents are not displayed publicly. Read the <Link to="/privacy-policy">Privacy Policy</Link>. If you need help, contact PickAndSync support.</p>
            </main>
        </div>
    );
}
