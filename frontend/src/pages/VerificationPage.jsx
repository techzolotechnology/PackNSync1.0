import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import './VerificationPage.css';
import { verificationsApi, vehiclesApi } from '../api/index.js';
import AadhaarRedactionEditor from './AadhaarRedactionEditor.jsx';
import { isSafeAadhaarUpload } from './aadhaarRedaction.js';

const DOCUMENTS = [
    { type: 'AADHAAR_FRONT', title: 'Aadhaar · front', group: 'Identity' },
    { type: 'AADHAAR_BACK', title: 'Aadhaar · back', group: 'Identity' },
    { type: 'PAN_FRONT', title: 'PAN · front', group: 'Identity' },
    { type: 'PAN_BACK', title: 'PAN · back', group: 'Identity' },
    { type: 'DL_FRONT', title: 'Driving licence · front', group: 'Driver' },
    { type: 'DL_BACK', title: 'Driving licence · back', group: 'Driver' },
];

const label = (status) => ({
    verified: ['Verified', 'ok'], pending: ['In review', 'warn'], rejected: ['Resubmit', 'bad'], expired: ['Resubmit', 'bad'],
})[String(status || '').toLowerCase()] || ['Needed', 'mute'];

export default function VerificationPage() {
    const [status, setStatus] = useState(null);
    const [loading, setLoading] = useState(true);
    const [busyType, setBusyType] = useState('');
    const [files, setFiles] = useState({});
    const [aadhaarErrors, setAadhaarErrors] = useState({});
    const [consent, setConsent] = useState(false);
    const [plate, setPlate] = useState('');
    const [rcFile, setRcFile] = useState(null);
    const [rcConsent, setRcConsent] = useState(false);
    const [vehicles, setVehicles] = useState([]);

    const fetchStatus = useCallback(async () => {
        setLoading(true);
        try {
            const [verification, fleet] = await Promise.all([
                verificationsApi.getStatus(), vehiclesApi.getMine().catch(() => ({ data: { data: [] } })),
            ]);
            setStatus(verification.data.data);
            setVehicles(fleet.data.data || []);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Unable to load verification status.');
        } finally { setLoading(false); }
    }, []);
    useEffect(() => { fetchStatus(); }, [fetchStatus]);

    const latest = status?.latestByType || {};
    const identityComplete = useMemo(() => ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK']
        .every((type) => latest[type]?.status === 'VERIFIED'), [latest]);

    const submit = async (type) => {
        const file = files[type];
        if (!file) return toast.error('Choose a photo or capture it with your camera.');
        if (type.startsWith('AADHAAR_') && !isSafeAadhaarUpload(file)) return toast.error('Prepare and review the redacted Aadhaar copy before submitting.');
        if (!consent) return toast.error('Review and accept the document privacy notice first.');
        setBusyType(type);
        try {
            const response = await verificationsApi.submit(type, file, consent, file.pickAndSyncRedactionMasks);
            toast.success(response.data.message || 'Document submitted for review.');
            setFiles((old) => ({ ...old, [type]: null }));
            await fetchStatus();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Document submission failed.');
        } finally { setBusyType(''); }
    };

    const submitRc = async (event) => {
        event.preventDefault();
        if (!plate.trim() || !rcFile) return toast.error('Enter the vehicle registration and choose its RC photo.');
        if (!rcConsent) return toast.error('Consent is required before submitting vehicle documents.');
        setBusyType('RC');
        try {
            const response = await verificationsApi.uploadRc(plate.trim(), rcFile, rcConsent);
            toast.success(response.data.message || 'RC submitted for review.');
            setPlate(''); setRcFile(null); setRcConsent(false); event.currentTarget.reset();
            await fetchStatus();
        } catch (error) {
            toast.error(error.response?.data?.message || 'RC submission failed.');
        } finally { setBusyType(''); }
    };

    if (loading) return <div className="verify-page"><div className="verify-shell"><p className="verify-loading">Checking your verification status…</p></div></div>;

    const renderDocument = ({ type, title }) => {
        const record = latest[type];
        const [stateLabel, tone] = label(record?.status);
        return (
            <li key={type} className={`verify-row tone-${tone}`}>
                <div className="verify-row-copy"><strong>{title}</strong><span>{record?.rejectionReason || 'Upload a clear, readable photo.'}</span></div>
                <span className={`verify-pill tone-${tone}`}>{stateLabel}</span>
                {record?.status !== 'VERIFIED' && record?.status !== 'PENDING' && (
                    <form className="verify-rc-form verify-document-upload" onSubmit={(event) => { event.preventDefault(); submit(type); }}>
                        {type.startsWith('AADHAAR_') ? <>
                            <AadhaarRedactionEditor
                                type={type}
                                onRedacted={(file) => setFiles((old) => ({ ...old, [type]: file }))}
                                onError={(message) => setAadhaarErrors((old) => ({ ...old, [type]: message }))}
                            />
                            {aadhaarErrors[type] && <p className="verify-mask-error" role="alert">{aadhaarErrors[type]}</p>}
                        </> : <label className="verify-file">
                            {files[type]?.name || 'Choose photo or use camera'}
                            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => {
                                const file = event.target.files?.[0] || null;
                                setFiles((old) => ({ ...old, [type]: file }));
                            }} />
                        </label>}
                        <button type="submit" className="btn btn-ghost verify-rc-btn" disabled={Boolean(busyType) || (type.startsWith('AADHAAR_') && !isSafeAadhaarUpload(files[type]))}>{busyType === type ? 'Submitting…' : 'Submit'}</button>
                    </form>
                )}
            </li>
        );
    };

    return (
        <div className="verify-page page-enter">
            <div className="verify-glow" aria-hidden="true" />
            <div className="verify-shell">
                <header className="verify-hero">
                    <p className="verify-kicker">Trust & safety</p>
                    <div className="verify-hero-top">
                        <h1 className="font-display">Verify your identity</h1>
                        <span className={`verify-chip tone-${identityComplete ? 'ok' : status?.hasPendingKyc ? 'warn' : 'mute'}`}>
                            {identityComplete ? 'Identity approved' : status?.hasPendingKyc ? 'Waiting on review' : 'Documents needed'}
                        </span>
                    </div>
                    <p>PickAndSync staff review your submitted images. This is a platform review, not government or UIDAI verification.</p>
                </header>

                <section className="verify-panel">
                    <div className="verify-panel-head">
                        <h2>Identity documents</h2>
                        <p>Submit front and back photos of Aadhaar and PAN. Use the redaction tool below to permanently cover Aadhaar numbers and QR codes; only the verified redacted copy is sent.</p>
                    </div>
                    <label className="verify-consent">
                        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
                        I consent to PickAndSync securely reviewing these images for account, driver, or vehicle checks. Images are stored privately and deleted after a review decision or 30 days if still pending. I will review the redacted Aadhaar copy before submitting.
                    </label>
                    <ul className="verify-list">{DOCUMENTS.filter((item) => item.group === 'Identity').map(renderDocument)}</ul>
                </section>

                <section className="verify-panel verify-panel-secondary">
                    <div className="verify-panel-head">
                        <h2>For drivers</h2>
                        <p>Both sides of your driving licence are required before you can book or drive a rental vehicle.</p>
                    </div>
                    <ul className="verify-list">{DOCUMENTS.filter((item) => item.group === 'Driver').map(renderDocument)}</ul>
                </section>

                <section className="verify-panel verify-panel-secondary">
                    <div className="verify-panel-head">
                        <h2>For vehicle hosts</h2>
                        <p>Each vehicle needs its RC photo and at least three clear vehicle photos before its listing can go live.</p>
                    </div>
                    {vehicles.length > 0 && <ul className="verify-list">{vehicles.map((vehicle) => (
                        <li className="verify-row" key={vehicle.id}>
                            <div className="verify-row-copy"><strong>{vehicle.make} {vehicle.model}</strong><span>{vehicle.images?.length || 0} vehicle photos · {vehicle.isVerified ? 'RC approved' : vehicle.rcUrl ? 'RC in review' : 'RC needed'}</span></div>
                        </li>
                    ))}</ul>}
                    <form className="verify-rc-form" onSubmit={submitRc}>
                        <label>
                            Vehicle registration number
                            <input type="text" autoComplete="off" maxLength={20} placeholder="Enter the plate for a vehicle in your fleet" value={plate} onChange={(event) => setPlate(event.target.value.toUpperCase())} required />
                        </label>
                        <label className="verify-file">
                            {rcFile?.name || 'Choose or capture the RC photo'}
                            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setRcFile(event.target.files?.[0] || null)} required />
                        </label>
                        <label className="verify-consent"><input type="checkbox" checked={rcConsent} onChange={(event) => setRcConsent(event.target.checked)} />I consent to PickAndSync staff reviewing this RC image for vehicle ownership checks. It is stored privately and deleted after a review decision or 30 days if still pending.</label>
                        <button type="submit" className="btn btn-primary verify-rc-btn" disabled={Boolean(busyType)}>{busyType === 'RC' ? 'Submitting…' : 'Submit RC for review'}</button>
                    </form>
                </section>

                <p className="verify-foot">Used only for account and listing review. Read the <Link to="/privacy-policy">Privacy Policy</Link>. · <Link to="/host">Host dashboard</Link></p>
            </div>
        </div>
    );
}
