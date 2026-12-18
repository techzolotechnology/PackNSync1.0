import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { rentalsApi, vehiclesApi, verificationsApi } from '../api/index.js';
import RentalBusinessProfile from '../components/RentalBusinessProfile.jsx';
import TermsAcceptanceModal from '../components/TermsAcceptanceModal.jsx';
import { STOCK, STOCK_IMG_SIZE } from '../constants/stockImages.js';
import { formatMoney } from '../config/markets.js';
import './HostDashboard.css';

const today = new Date().toISOString().slice(0, 10);
const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

const FALLBACK_THUMB = STOCK.carHero;
const FALLBACK_BIKE_THUMB = STOCK.bikeHero;

const VEHICLE_TYPES = [
    { id: 'CAR', label: 'Car', makeHint: 'Toyota', modelHint: 'Innova', seats: 5, defaultFuel: 'Petrol', actualType: 'CAR' },
    { id: 'CNG_CAR', label: 'CNG Car', makeHint: 'Maruti Suzuki', modelHint: 'WagonR CNG / Ertiga CNG', seats: 5, defaultFuel: 'CNG', actualType: 'CAR' },
    { id: 'BIKE', label: 'Bike', makeHint: 'Royal Enfield', modelHint: 'Classic 350', seats: 2, defaultFuel: 'Petrol', actualType: 'BIKE' },
    { id: 'SCOOTER', label: 'Scooter', makeHint: 'Honda', modelHint: 'Activa 6G', seats: 2, defaultFuel: 'Petrol', actualType: 'SCOOTER' },
];

const initialVehicleForm = {
    make: '',
    model: '',
    year: 2024,
    type: 'CAR',
    licensePlate: '',
    seats: 5,
    fuelType: 'Petrol',
    transmission: 'Automatic',
};

function isTwoWheeler(type) {
    return type === 'BIKE' || type === 'SCOOTER';
}

function typeLabel(type, fuelType) {
    if (fuelType === 'CNG' && type === 'CAR') return 'CNG Car';
    return VEHICLE_TYPES.find((t) => t.id === type)?.label || type || 'Car';
}

const initialListingForm = {
    vehicleId: '',
    pricePerDay: 2000,
    location: 'Bangalore',
    description: '',
    availableFrom: today,
    availableTo: nextMonth,
};

function formatPrice(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return null;
    return `₹${n.toLocaleString('en-IN')} per day`;
}

export default function HostDashboard() {
    const navigate = useNavigate();
    const [tab, setTab] = useState('vehicles');
    const [vehicles, setVehicles] = useState([]);
    const [bookings, setBookings] = useState([]);
    const [kycStatus, setKycStatus] = useState(null);
    const [showAddForm, setShowAddForm] = useState(false);
    const [showListingForm, setShowListingForm] = useState(false);
    const [termsModal, setTermsModal] = useState({ open: false, policyType: null, action: null });
    const [termsLoading, setTermsLoading] = useState(false);
    const [formData, setFormData] = useState(initialVehicleForm);
    const [vehicleImages, setVehicleImages] = useState([]);
    const [rcFile, setRcFile] = useState(null);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [savingVehicle, setSavingVehicle] = useState(false);
    const [rcUploadTarget, setRcUploadTarget] = useState(null);
    const [rcConsent, setRcConsent] = useState(false);
    const [listingForm, setListingForm] = useState(initialListingForm);
    const [message, setMessage] = useState('');
    const [earnings, setEarnings] = useState(null);

    useEffect(() => {
        fetchDashboard();
        verificationsApi.getStatus().then((res) => setKycStatus(res.data.data)).catch(() => {});
    }, []);

    const fetchDashboard = async () => {
        setMessage('');
        try {
            const [vehiclesRes, bookingsRes] = await Promise.all([
                vehiclesApi.getMine(),
                rentalsApi.getHostBookings(),
            ]);
            setVehicles(vehiclesRes.data.data || []);
            setBookings(bookingsRes.data.data || []);
            rentalsApi.getMyEarnings().then((res) => setEarnings(res.data.data)).catch(() => {});
        } catch (err) {
            setMessage(err.response?.data?.message || 'Unable to load host dashboard.');
        }
    };

    const upcomingBookings = useMemo(
        () => bookings.filter((b) => ['PENDING', 'CONFIRMED', 'ACTIVE'].includes(b.status)),
        [bookings],
    );

    const requireListingCompliance = async (action) => {
        if (!kycStatus?.isFullyVerified) {
            toast.error('Complete KYC and wait for admin approval.');
            navigate('/verify');
            return;
        }
        const policyRes = await verificationsApi.getPolicyStatus();
        if (!policyRes.data.data?.status?.LISTING_TERMS) {
            setTermsModal({ open: true, policyType: 'LISTING_TERMS', action });
            return;
        }
        await action();
    };

    const handleTermsAccept = async () => {
        setTermsLoading(true);
        try {
            await verificationsApi.acceptPolicy(termsModal.policyType);
            setTermsModal({ open: false, policyType: null, action: null });
            if (termsModal.action) await termsModal.action();
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not save acceptance.');
        } finally {
            setTermsLoading(false);
        }
    };

    const setVehicleType = (typeId) => {
        const preset = VEHICLE_TYPES.find((t) => t.id === typeId);
        const resolvedType = preset?.actualType || typeId;
        setFormData((f) => ({
            ...f,
            type: resolvedType,
            seats: preset?.seats ?? f.seats,
            transmission: isTwoWheeler(resolvedType)
                ? (f.transmission === 'Diesel' ? 'Automatic' : f.transmission === 'Manual' ? 'Manual' : f.transmission)
                : f.transmission,
            fuelType: preset?.defaultFuel || (isTwoWheeler(resolvedType) && f.fuelType === 'Diesel' ? 'Petrol' : f.fuelType),
        }));
    };

    const resetAddForm = () => {
        setShowAddForm(false);
        setFormData(initialVehicleForm);
        setVehicleImages([]);
        setRcFile(null);
        setRcConsent(false);
    };

    const handleAddVehicle = async (e) => {
        e.preventDefault();
        if (vehicleImages.length < 3) {
            toast.error('Add at least three clear vehicle photos: front, rear, and side or interior.');
            return;
        }
        if (!rcFile) {
            toast.error('Upload a clear photo of the vehicle RC.');
            return;
        }
        if (!rcConsent) {
            toast.error('Consent is required before submitting vehicle documents.');
            return;
        }
        await requireListingCompliance(async () => {
            setMessage('');
            setSavingVehicle(true);
            try {
                const plate = String(formData.licensePlate || '').trim().toUpperCase();
                await vehiclesApi.create({ ...formData, licensePlate: plate, images: vehicleImages });
                const rcRes = await verificationsApi.uploadRc(plate, rcFile, rcConsent);
                toast.success(rcRes.data.message || 'Vehicle added and RC submitted for review.');
                resetAddForm();
                fetchDashboard();
            } catch (err) {
                setMessage(err.response?.data?.message || 'Failed to add vehicle.');
            } finally {
                setSavingVehicle(false);
            }
        });
    };

    const handleUploadRc = async (e) => {
        e.preventDefault();
        if (!rcUploadTarget) return;
        if (!rcFile) {
            toast.error('Choose a clear photo of the RC.');
            return;
        }
        if (!rcConsent) {
            toast.error('Consent is required before submitting vehicle documents.');
            return;
        }
        setSavingVehicle(true);
        setMessage('');
        try {
            const res = await verificationsApi.uploadRc(rcUploadTarget.licensePlate, rcFile, rcConsent);
            toast.success(res.data.message || 'RC submitted for review.');
            setRcUploadTarget(null);
            setRcFile(null);
            setRcConsent(false);
            fetchDashboard();
        } catch (err) {
            setMessage(err.response?.data?.message || 'RC upload failed.');
        } finally {
            setSavingVehicle(false);
        }
    };

    const rcLabel = (vehicle) => {
        if (vehicle.isVerified) return { text: 'RC verified', className: 'rc-ok' };
        if (vehicle.rcUrl) return { text: 'RC under review', className: 'rc-pending' };
        return { text: 'RC required', className: 'rc-needed' };
    };

    const handleVehiclePhoto = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (vehicleImages.length >= 5) {
            toast.error('Maximum 5 photos per vehicle.');
            return;
        }
        setUploadingImage(true);
        try {
            const res = await vehiclesApi.uploadImage(file);
            setVehicleImages((prev) => [...prev, res.data.data.url]);
            toast.success('Photo uploaded.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Photo upload failed.');
        } finally {
            setUploadingImage(false);
            e.target.value = '';
        }
    };

    const openListingForm = (vehicle) => {
        if (!vehicle.isVerified) {
            if (!vehicle.rcUrl) {
                toast.error('Upload the vehicle RC first.');
                setRcUploadTarget(vehicle);
                setRcFile(null);
                setRcConsent(false);
                return;
            }
            toast.error('Wait for admin to approve this vehicle RC before listing.');
            return;
        }
        setListingForm({ ...initialListingForm, vehicleId: vehicle.id });
        setShowListingForm(true);
    };

    const handleCreateListing = async (e) => {
        e.preventDefault();
        await requireListingCompliance(async () => {
            setMessage('');
            try {
                await rentalsApi.createListing(listingForm);
                toast.success('Listing published.');
                setShowListingForm(false);
                setListingForm(initialListingForm);
                fetchDashboard();
            } catch (err) {
                setMessage(err.response?.data?.message || 'Failed to list vehicle.');
            }
        });
    };

    return (
        <div className="host-page">
            <div className="container host-inner">
                <header className="host-header">
                    <div>
                        <h1>Host a Vehicle</h1>
                        <p>List your car, bike, or scooter and earn when travelers need wheels.</p>
                    </div>
                    <button type="button" className="host-add-btn" onClick={() => setShowAddForm(true)}>
                        Add vehicle
                    </button>
                </header>

                <RentalBusinessProfile />
                {message && <div className="host-banner warn">{message}</div>}

                {earnings && (earnings.upcoming > 0 || earnings.onHold > 0 || earnings.released > 0) && (
                    <section className="host-earnings" aria-label="Your earnings">
                        <div>
                            <span>Coming to your wallet</span>
                            <strong>{formatMoney(earnings.upcoming)}</strong>
                            <em>Released 24 hours after each trip ends</em>
                        </div>
                        {earnings.onHold > 0 && (
                            <div>
                                <span>On hold</span>
                                <strong>{formatMoney(earnings.onHold)}</strong>
                                <em>A renter raised an issue — we&apos;ll be in touch</em>
                            </div>
                        )}
                        <div>
                            <span>Paid to your wallet</span>
                            <strong>{formatMoney(earnings.released)}</strong>
                            <em><Link to="/wallet">Withdraw from wallet →</Link></em>
                        </div>
                    </section>
                )}

                {!kycStatus?.isFullyVerified && (
                    <div className="host-banner">
                        <Link to="/verify">Verify your identity</Link> before adding vehicles or listings.
                    </div>
                )}

                <div className="host-tabs" role="tablist">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'vehicles'}
                        className={tab === 'vehicles' ? 'active' : ''}
                        onClick={() => setTab('vehicles')}
                    >
                        Vehicles Listed ({vehicles.length})
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={tab === 'bookings'}
                        className={tab === 'bookings' ? 'active' : ''}
                        onClick={() => setTab('bookings')}
                    >
                        Upcoming Bookings ({upcomingBookings.length})
                    </button>
                </div>

                {tab === 'vehicles' ? (
                    vehicles.length === 0 ? (
                        <div className="host-empty">
                            <h3>No vehicles yet</h3>
                            <p>Add your first car, bike, or scooter to start hosting on PickAndSync.</p>
                            <button type="button" className="host-add-btn" onClick={() => setShowAddForm(true)}>
                                Add vehicle
                            </button>
                        </div>
                    ) : (
                        <div className="host-vehicle-grid">
                            {vehicles.map((vehicle) => {
                                const listing = vehicle.listings?.[0];
                                const booked = Boolean(listing?.bookings?.length);
                                const price = formatPrice(listing?.pricePerDay);
                                const thumb = vehicle.images?.[0]
                                    || (isTwoWheeler(vehicle.type) ? FALLBACK_BIKE_THUMB : FALLBACK_THUMB);
                                const title = `${vehicle.make} ${vehicle.model}`.trim();
                                const rc = rcLabel(vehicle);
                                const needsRc = !vehicle.isVerified && !vehicle.rcUrl;

                                return (
                                    <article key={vehicle.id} className="host-v-card">
                                        <div className="host-v-top">
                                            <img
                                                src={thumb}
                                                alt={title}
                                                className="host-v-thumb"
                                                loading="lazy"
                                                width={STOCK_IMG_SIZE.hostThumb.width}
                                                height={STOCK_IMG_SIZE.hostThumb.height}
                                            />
                                            <div className="host-v-meta">
                                                <h3>{title}</h3>
                                                <span className="host-type-badge">{typeLabel(vehicle.type, vehicle.fuelType)}</span>
                                                <span className={`host-v-status ${booked ? 'booked' : listing ? 'available' : 'idle'}`}>
                                                    {booked ? 'Booked' : listing ? 'Available' : 'Not listed'}
                                                </span>
                                                <span className={`host-rc-pill ${rc.className}`}>{rc.text}</span>
                                            </div>
                                        </div>
                                        <div className="host-v-foot">
                                            <strong className="host-v-price">
                                                {price || (needsRc ? 'RC photo required' : vehicle.isVerified ? 'Set a daily rate' : 'Awaiting RC approval')}
                                            </strong>
                                            {needsRc ? (
                                                <button
                                                    type="button"
                                                    className="host-v-action"
                                                    onClick={() => { setRcUploadTarget(vehicle); setRcFile(null); setRcConsent(false); }}
                                                >
                                                    Upload RC
                                                </button>
                                            ) : (
                                                <button
                                                    type="button"
                                                    className="host-v-action"
                                                    onClick={() => openListingForm(vehicle)}
                                                    disabled={!vehicle.isVerified && !listing}
                                                >
                                                    {listing ? 'Update listing' : 'Create listing'}
                                                </button>
                                            )}
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                    )
                ) : upcomingBookings.length === 0 ? (
                    <div className="host-empty">
                        <h3>No upcoming bookings</h3>
                        <p>When renters request your cars or bikes, they will show up here.</p>
                    </div>
                ) : (
                    <div className="host-booking-list">
                        {upcomingBookings.map((booking) => {
                            const v = booking.listing?.vehicle;
                            const title = v ? `${v.make} ${v.model}` : 'Vehicle';
                            return (
                                <article key={booking.id} className="host-b-card">
                                    <div>
                                        <h3>{title}</h3>
                                        <p>
                                            {booking.renter?.name || 'Renter'} ·{' '}
                                            {new Date(booking.startDate).toLocaleDateString()} –{' '}
                                            {new Date(booking.endDate).toLocaleDateString()}
                                        </p>
                                    </div>
                                    <div className="host-b-meta">
                                        <strong>{formatMoney(booking.hostAmount ?? booking.totalPrice, booking.listing?.currency)}</strong>
                                        <small className="host-b-earn">you earn</small>
                                        <span className={`host-b-status ${booking.status.toLowerCase()}`}>
                                            {booking.status}
                                        </span>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </div>

            {showAddForm && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h3>Add {typeLabel(formData.type, formData.fuelType).toLowerCase()}</h3>
                        <form onSubmit={handleAddVehicle}>
                            <div className="host-type-chips" role="group" aria-label="Vehicle type">
                                {VEHICLE_TYPES.map((t) => {
                                    const isActive = t.id === 'CNG_CAR'
                                        ? formData.type === 'CAR' && formData.fuelType === 'CNG'
                                        : t.id === 'CAR'
                                            ? formData.type === 'CAR' && formData.fuelType !== 'CNG'
                                            : formData.type === t.id;
                                    return (
                                        <button
                                            key={t.id}
                                            type="button"
                                            className={`host-type-chip ${isActive ? 'active' : ''}`}
                                            onClick={() => setVehicleType(t.id)}
                                        >
                                            {t.label}
                                        </button>
                                    );
                                })}
                            </div>
                            <input
                                type="text"
                                placeholder={`Make (e.g. ${
                                    formData.type === 'CAR' && formData.fuelType === 'CNG'
                                        ? 'Maruti Suzuki'
                                        : VEHICLE_TYPES.find((t) => t.id === formData.type)?.makeHint || 'Toyota'
                                })`}
                                value={formData.make}
                                onChange={(e) => setFormData({ ...formData, make: e.target.value })}
                                required
                            />
                            <input
                                type="text"
                                placeholder={`Model (e.g. ${
                                    formData.type === 'CAR' && formData.fuelType === 'CNG'
                                        ? 'WagonR CNG / Ertiga CNG'
                                        : VEHICLE_TYPES.find((t) => t.id === formData.type)?.modelHint || 'Innova'
                                })`}
                                value={formData.model}
                                onChange={(e) => setFormData({ ...formData, model: e.target.value })}
                                required
                            />
                            <input type="number" placeholder="Year" value={formData.year} onChange={(e) => setFormData({ ...formData, year: e.target.value })} required />
                            <input type="text" placeholder="License Plate" value={formData.licensePlate} onChange={(e) => setFormData({ ...formData, licensePlate: e.target.value.toUpperCase() })} required />
                            {!isTwoWheeler(formData.type) && (
                                <input type="number" placeholder="Seats" value={formData.seats} onChange={(e) => setFormData({ ...formData, seats: e.target.value })} required min="1" max="12" />
                            )}
                            <select value={formData.fuelType} onChange={(e) => setFormData({ ...formData, fuelType: e.target.value })}>
                                <option value="Petrol">Petrol</option>
                                {!isTwoWheeler(formData.type) && <option value="Diesel">Diesel</option>}
                                {!isTwoWheeler(formData.type) && <option value="CNG">CNG</option>}
                                <option value="Electric">Electric</option>
                            </select>
                            <select value={formData.transmission} onChange={(e) => setFormData({ ...formData, transmission: e.target.value })}>
                                {isTwoWheeler(formData.type) ? (
                                    <>
                                        <option value="Automatic">Automatic</option>
                                        <option value="Manual">Geared</option>
                                    </>
                                ) : (
                                    <>
                                        <option value="Automatic">Automatic</option>
                                        <option value="Manual">Manual</option>
                                    </>
                                )}
                            </select>
                            <label className="vehicle-photo-label">
                                Photos (up to 5)
                                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={handleVehiclePhoto} disabled={uploadingImage || savingVehicle} />
                            </label>
                            {vehicleImages.length > 0 && (
                                <div className="vehicle-photo-preview">
                                    {vehicleImages.map((url) => (
                                        <img key={url} src={url} alt="Vehicle" loading="lazy" width={800} height={600} />
                                    ))}
                                </div>
                            )}
                            <label className="vehicle-photo-label">
                                RC photo (required)
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    capture="environment"
                                    required
                                    disabled={savingVehicle}
                                    onChange={(e) => setRcFile(e.target.files?.[0] || null)}
                                />
                            </label>
                            {rcFile && <p className="host-file-name">{rcFile.name}</p>}
                            <label className="host-rc-consent"><input type="checkbox" checked={rcConsent} onChange={(event) => setRcConsent(event.target.checked)} />I consent to PickAndSync staff reviewing this RC image for vehicle ownership checks. It is stored privately and deleted after a review decision or 30 days if still pending.</label>
                            <p className="host-form-hint">PickAndSync staff review the RC photo. The vehicle stays unavailable until the RC and vehicle photos are approved.</p>
                            <div className="modal-btns">
                                <button type="submit" className="save-btn" disabled={savingVehicle}>
                                    {savingVehicle ? 'Saving…' : `Save ${typeLabel(formData.type).toLowerCase()}`}
                                </button>
                                <button type="button" className="cancel-btn" disabled={savingVehicle} onClick={resetAddForm}>Cancel</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {rcUploadTarget && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h3>Upload RC — {rcUploadTarget.make} {rcUploadTarget.model}</h3>
                        <p className="host-form-hint">Plate: {rcUploadTarget.licensePlate}. Use a clear photo of the registration certificate.</p>
                        <form onSubmit={handleUploadRc}>
                            <label className="vehicle-photo-label">
                                RC photo
                                <input
                                    type="file"
                                    accept="image/jpeg,image/png,image/webp"
                                    capture="environment"
                                    required
                                    disabled={savingVehicle}
                                    onChange={(e) => setRcFile(e.target.files?.[0] || null)}
                                />
                            </label>
                            {rcFile && <p className="host-file-name">{rcFile.name}</p>}
                            <label className="host-rc-consent"><input type="checkbox" checked={rcConsent} onChange={(event) => setRcConsent(event.target.checked)} />I consent to PickAndSync staff reviewing this RC image for vehicle ownership checks. It is stored privately and deleted after a review decision or 30 days if still pending.</label>
                            <div className="modal-btns">
                                <button type="submit" className="save-btn" disabled={savingVehicle}>
                                    {savingVehicle ? 'Uploading…' : 'Submit RC'}
                                </button>
                                <button
                                    type="button"
                                    className="cancel-btn"
                                    disabled={savingVehicle}
                                    onClick={() => { setRcUploadTarget(null); setRcFile(null); setRcConsent(false); }}
                                >
                                    Cancel
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {showListingForm && (
                <div className="modal-overlay">
                    <div className="modal-content">
                        <h3>Create Rental Listing</h3>
                        <form onSubmit={handleCreateListing}>
                            <input type="number" min="1" placeholder="Price per day" value={listingForm.pricePerDay} onChange={(e) => setListingForm({ ...listingForm, pricePerDay: e.target.value })} required />
                            <input type="text" placeholder="Pickup location" value={listingForm.location} onChange={(e) => setListingForm({ ...listingForm, location: e.target.value })} required />
                            <textarea placeholder="Description" value={listingForm.description} onChange={(e) => setListingForm({ ...listingForm, description: e.target.value })} />
                            <label>Available from</label>
                            <input type="date" min={today} value={listingForm.availableFrom} onChange={(e) => setListingForm({ ...listingForm, availableFrom: e.target.value })} required />
                            <label>Available to</label>
                            <input type="date" min={listingForm.availableFrom} value={listingForm.availableTo} onChange={(e) => setListingForm({ ...listingForm, availableTo: e.target.value })} required />
                            <div className="modal-btns">
                                <button type="submit" className="save-btn">Publish Listing</button>
                                <button type="button" className="cancel-btn" onClick={() => setShowListingForm(false)}>Cancel</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            <TermsAcceptanceModal
                isOpen={termsModal.open}
                policyType={termsModal.policyType}
                onAccept={handleTermsAccept}
                onClose={() => setTermsModal({ open: false, policyType: null, action: null })}
                loading={termsLoading}
            />
        </div>
    );
}
