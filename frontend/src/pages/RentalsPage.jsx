import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { rentalsApi, verificationsApi } from '../api/index.js';
import { useAuthStore } from '../store/authStore.js';
import { useAuthUiStore } from '../store/authUiStore.js';
import { rentalGrowthMarket, trackWebsiteEvent } from '../utils/websiteGrowth.js';
import { broaderRentalRegion } from '../../../shared/rentalLocations.mjs';
import TermsAcceptanceModal from '../components/TermsAcceptanceModal.jsx';
import useGoFlyMotion from '../hooks/useGoFlyMotion.js';
import { CAR_FALLBACKS, BIKE_FALLBACKS, STOCK_IMG_SIZE } from '../constants/stockImages.js';
import { wakeApi } from '../utils/apiResilience.js';
import { readViewCache, viewCacheKey, writeViewCache } from '../utils/viewCache.js';
import { formatMoney } from '../config/markets.js';
import './RentalsPage.css';

const today = new Date().toISOString().slice(0, 10);

function nextRentalDate(date) {
    const midnight = Date.parse(`${date}T00:00:00Z`);
    if (!Number.isFinite(midnight)) return '';
    return new Date(midnight + 86400000).toISOString().slice(0, 10);
}

const CAR_CATEGORIES = [
    {
        id: 'luxury',
        label: 'Luxury Sedans',
        accent: 'teal',
        icon: 'sedan',
        thumb: CAR_FALLBACKS[3],
        match: (v) => /bmw|mercedes|audi|jaguar|lexus|city|sedan|honda/i.test(`${v.make} ${v.model}`),
    },
    {
        id: 'cng',
        label: 'CNG Cars',
        accent: 'teal',
        icon: 'cng',
        thumb: CAR_FALLBACKS[0],
        match: (v) => /cng/i.test(`${v.fuelType || ''} ${v.make || ''} ${v.model || ''}`),
    },
    {
        id: 'suv',
        label: 'SUVs',
        accent: 'orange',
        icon: 'suv',
        thumb: CAR_FALLBACKS[1],
        match: (v) => /suv|xuv|fortuner|harrier|scorpio|endeavour|creta|mahindra|toyota|hyundai/i.test(`${v.make} ${v.model} ${v.type || ''}`),
    },
    {
        id: 'electric',
        label: 'Electric Cars',
        accent: 'orange',
        icon: 'ev',
        thumb: CAR_FALLBACKS[2],
        match: (v) => /electric|ev|nexon|tiago/i.test(`${v.fuelType} ${v.make} ${v.model}`),
    },
    {
        id: 'classics',
        label: 'Classics',
        accent: 'orange',
        icon: 'classic',
        thumb: CAR_FALLBACKS[0],
        match: (v) => /classic|ambassador|contessa/i.test(`${v.make} ${v.model}`) || (Number(v.year) > 0 && Number(v.year) < 2000),
    },
];

const BIKE_CATEGORIES = [
    {
        id: 'commuter',
        label: 'Commuter',
        accent: 'teal',
        icon: 'commuter',
        thumb: BIKE_FALLBACKS[0],
        match: (v) => /splendor|shine|pulsar 150|cb100|cb 100|unicorn|fz-s|commuter|apache 160/i.test(`${v.make} ${v.model}`)
            || (v.type === 'BIKE' && !/classic|bullet|duke|r15|ktm|ninja|activa|scoopy|jupiter|access|scooty|ather|ola/i.test(`${v.make} ${v.model}`)),
    },
    {
        id: 'sports',
        label: 'Sports',
        accent: 'orange',
        icon: 'sports',
        thumb: BIKE_FALLBACKS[1],
        match: (v) => /duke|r15|ktm|ninja|sports|rs|apache rr|mt-15|gixxer/i.test(`${v.make} ${v.model}`),
    },
    {
        id: 'scooter',
        label: 'Scooters',
        accent: 'orange',
        icon: 'scooter',
        thumb: BIKE_FALLBACKS[2],
        match: (v) => v.type === 'SCOOTER'
            || /activa|scoopy|jupiter|access|scooty|fascino|ntorq|burgman|dio/i.test(`${v.make} ${v.model}`),
    },
    {
        id: 'electric-bike',
        label: 'Electric',
        accent: 'teal',
        icon: 'ev',
        thumb: BIKE_FALLBACKS[3],
        match: (v) => /electric|ev|ather|ola s1|tvsiq|chetak/i.test(`${v.fuelType} ${v.make} ${v.model}`),
    },
];

function CategoryIcon({ type }) {
    if (type === 'cng') {
        return (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                <rect x="3" y="4" width="11" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" />
                <path d="M6 8h5M14 9h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9l-2-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="8.5" cy="14" r="1.5" fill="currentColor" />
            </svg>
        );
    }
    if (type === 'ev') {
        return (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                <path d="M13 3L6 14h5l-1 7 8-12h-5l0-6z" fill="currentColor" />
            </svg>
        );
    }
    if (type === 'suv') {
        return (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                <path d="M4 14h16l-1.2-4.2A3 3 0 0 0 15.9 8H8.1a3 3 0 0 0-2.9 1.8L4 14z" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="7.5" cy="15.5" r="1.5" fill="currentColor" />
                <circle cx="16.5" cy="15.5" r="1.5" fill="currentColor" />
            </svg>
        );
    }
    if (type === 'classic') {
        return (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                <path d="M5 15h14l-1-4H6l-1 4zM7 11l1.5-3h7L17 11" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
                <circle cx="8" cy="16" r="1.4" fill="currentColor" />
                <circle cx="16" cy="16" r="1.4" fill="currentColor" />
            </svg>
        );
    }
    if (type === 'scooter' || type === 'commuter' || type === 'sports') {
        return (
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
                <circle cx="6.5" cy="16.5" r="2.4" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="17.5" cy="16.5" r="2.4" stroke="currentColor" strokeWidth="1.6" />
                <path d="M8.8 16h5.2l1.4-5.2H11L8.8 16zM12.5 10.8V8.5h2.2" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
        );
    }
    return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
            <path d="M4 15h16l-1.5-5H5.5L4 15z" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="7.5" cy="16.2" r="1.4" fill="currentColor" />
            <circle cx="16.5" cy="16.2" r="1.4" fill="currentColor" />
        </svg>
    );
}

function kindFromParams(params) {
    const raw = String(params.get('kind') || 'car').toLowerCase();
    return raw === 'bike' || raw === 'bikes' ? 'bike' : 'car';
}

/** @param {{ city?: { name: string, location: string, intro: string } }} props — set on /rentals/:city landing pages */
export default function RentalsPage({ city = null }) {
    const user = useAuthStore((s) => s.user);
    const openAuth = useAuthUiStore((s) => s.openAuth);
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const kind = kindFromParams(searchParams);
    const isBike = kind === 'bike';
    const requestedDate = searchParams.get('startDate');
    const initialStart = requestedDate >= today && nextRentalDate(requestedDate) ? requestedDate : today;
    const initialEnd = nextRentalDate(initialStart);

    // Returning to this search shows the last results straight away (no skeleton, no jump).
    const [initialCache] = useState(() => {
        const params = { startDate: initialStart, endDate: initialEnd, kind: isBike ? 'bike' : 'car' };
        const initialLocation = (searchParams.get('location') || city?.location || '').trim();
        if (initialLocation) params.location = initialLocation;
        return readViewCache(viewCacheKey('rentals', params));
    });
    const [listings, setListings] = useState(() => initialCache?.listings ?? []);
    const [otherPickupLocations, setOtherPickupLocations] = useState([]);
    const [feePercent, setFeePercent] = useState(() => initialCache?.feePercent ?? null);
    const [location, setLocation] = useState(() => searchParams.get('location') || city?.location || '');
    const [startDate, setStartDate] = useState(initialStart);
    const [endDate, setEndDate] = useState(initialEnd);
    const [priceMin, setPriceMin] = useState(50);
    const [priceMax, setPriceMax] = useState(500);
    const [category, setCategory] = useState(() => searchParams.get('category') || '');
    const [sortBy, setSortBy] = useState('price');
    const [loading, setLoading] = useState(() => !initialCache);
    const [loadError, setLoadError] = useState('');
    const [pendingListing, setPendingListing] = useState(null);
    const [termsOpen, setTermsOpen] = useState(false);
    const [termsLoading, setTermsLoading] = useState(false);
    const motionRef = useRef(null);
    const startDateInput = useRef(null);
    const latestSearch = useRef(0);

    const categories = isBike ? BIKE_CATEGORIES : CAR_CATEGORIES;
    const fallbacks = isBike ? BIKE_FALLBACKS : CAR_FALLBACKS;

    useGoFlyMotion(motionRef, [listings, loading, category, kind]);

    const setKind = (next) => {
        const params = new URLSearchParams(searchParams);
        if (next === 'bike') params.set('kind', 'bike');
        else params.delete('kind');
        setSearchParams(params, { replace: true });
        setCategory('');
    };

    useEffect(() => {
        fetchListings();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kind]);

    const fetchListings = async (pickup = location) => {
        const search = ++latestSearch.current;
        setLoadError('');
        setOtherPickupLocations([]);
        wakeApi();
        const params = {
            startDate,
            endDate,
            kind: isBike ? 'bike' : 'car',
        };
        if (pickup.trim()) params.location = pickup.trim();

        const cacheKey = viewCacheKey('rentals', params);
        const cached = readViewCache(cacheKey);
        if (cached) {
            setListings(cached.listings);
            setFeePercent(cached.feePercent);
            setLoading(false);
        } else {
            setLoading(true);
        }

        const attempt = () => rentalsApi.getListings(params);
        try {
            let res;
            try {
                res = await attempt();
            } catch (firstErr) {
                // Render cold starts often time out once — wake and retry.
                await new Promise((r) => setTimeout(r, 1500));
                wakeApi();
                res = await attempt();
            }
            const fresh = res.data.data || [];
            const fee = res.data.meta?.platformFeePercent ?? null;
            if (search !== latestSearch.current) return;
            const dimensions = { market: rentalGrowthMarket(params.location), vehicle: params.kind };
            trackWebsiteEvent('rental_search', dimensions);
            if (fresh.length === 0) trackWebsiteEvent('rental_no_results', dimensions);
            setListings(fresh);
            setFeePercent(fee);
            writeViewCache(cacheKey, { listings: fresh, feePercent: fee });
            const region = broaderRentalRegion(params.location || '');
            if (fresh.length === 0 && region) {
                const alternatives = await rentalsApi.getListings({ ...params, location: region }).catch(() => null);
                if (search === latestSearch.current && alternatives) {
                    const labels = alternatives.data.data.map((listing) => listing.location);
                    setOtherPickupLocations([...new Set(labels)].slice(0, 3));
                }
            }
        } catch (err) {
            // Keep showing the last results if only the refresh failed.
            if (!cached && search === latestSearch.current) {
                setListings([]);
                setLoadError(err.response?.data?.message || 'Unable to load rental listings. Try Search again in a moment.');
            }
        } finally {
            if (search === latestSearch.current) setLoading(false);
        }
    };

    const priceFactor = isBike ? 4 : 40;
    const minPrice = priceMin === 50 ? 0 : priceMin * priceFactor;
    const maxPrice = priceMax === 500 ? Infinity : priceMax * priceFactor;
    const minLabel = minPrice ? formatMoney(minPrice, 'INR') : 'No minimum';
    const maxLabel = Number.isFinite(maxPrice) ? formatMoney(maxPrice, 'INR') : 'No maximum';
    let priceLabel = 'Any price';
    if (minPrice && Number.isFinite(maxPrice)) priceLabel = `${minLabel} – ${maxLabel}`;
    else if (minPrice) priceLabel = `From ${minLabel}`;
    else if (Number.isFinite(maxPrice)) priceLabel = `Up to ${maxLabel}`;

    const filtered = useMemo(() => {
        let rows = [...listings];
        const cat = categories.find((c) => c.id === category);
        if (cat) rows = rows.filter((l) => cat.match(l.vehicle));

        rows = rows.filter((l) => {
            const p = Number(l.pricePerDay);
            return p >= minPrice && p <= maxPrice;
        });

        if (sortBy === 'price') rows.sort((a, b) => a.pricePerDay - b.pricePerDay);
        if (sortBy === 'price-desc') rows.sort((a, b) => b.pricePerDay - a.pricePerDay);
        return rows;
    }, [listings, category, minPrice, maxPrice, sortBy, categories]);

    const handleSearch = (e) => {
        e.preventDefault();
        fetchListings();
    };

    const completeBooking = async (listing) => {
        try {
            const res = await rentalsApi.book({ listingId: listing.id, startDate, endDate });
            if (res.data?.data?.id) trackWebsiteEvent('booking_requested');
            const pricing = res.data?.pricing;
            toast.success(pricing
                ? `Booking request sent. Total ${formatMoney(pricing.totalPrice, listing.currency)} (${formatMoney(pricing.hostAmount, listing.currency)} + ${formatMoney(pricing.platformFee, listing.currency)} service fee)`
                : 'Booking request sent.');
        } catch (err) {
            const msg = err.response?.data?.message || 'Booking failed.';
            if (msg.includes('verification') || msg.includes('KYC')) {
                toast.error(msg);
                navigate('/verify');
                return;
            }
            toast.error(msg);
        }
    };

    const handleBook = async (listing) => {
        trackWebsiteEvent('booking_started');
        if (!user) {
            openAuth('login');
            return;
        }
        try {
            const statusRes = await verificationsApi.getStatus();
            if (!statusRes.data.data?.isFullyVerified) {
                toast.error('Complete identity verification before renting.');
                navigate('/verify');
                return;
            }
            const policyRes = await verificationsApi.getPolicyStatus();
            if (!policyRes.data.data?.status?.RENTAL_TERMS) {
                setPendingListing(listing);
                setTermsOpen(true);
                return;
            }
            await completeBooking(listing);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to start booking.');
        }
    };

    const handleTermsAccept = async () => {
        setTermsLoading(true);
        try {
            await verificationsApi.acceptPolicy('RENTAL_TERMS');
            setTermsOpen(false);
            if (pendingListing) {
                await completeBooking(pendingListing);
                setPendingListing(null);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not save acceptance.');
        } finally {
            setTermsLoading(false);
        }
    };

    const noun = isBike ? 'bike' : 'car';
    const nounPlural = isBike ? 'bikes' : 'cars';

    return (
        <div className={`cr-page page-atmosphere page-enter ${isBike ? 'cr-kind-bike' : 'cr-kind-car'}`} ref={motionRef}>
            <section className="cr-hero">
                <div className="cr-hero-media ps-parallax" aria-hidden="true" />
                <div className="cr-hero-fx" aria-hidden="true">
                    <svg className="cr-waves" viewBox="0 0 1440 420" preserveAspectRatio="none">
                        <path d="M-40,280 C200,140 380,340 560,220 C740,100 920,300 1100,200 C1280,100 1400,260 1520,180" />
                        <path d="M-40,320 C220,180 400,360 580,250 C760,140 940,330 1120,240 C1300,150 1420,300 1520,220" />
                    </svg>
                    <div className="cr-bokeh">
                        {Array.from({ length: 14 }).map((_, i) => <span key={i} />)}
                    </div>
                </div>

                <div className="container cr-hero-inner">
                    <div className="cr-kind-toggle ps-reveal" role="tablist" aria-label="Rent cars or bikes">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={!isBike}
                            className={!isBike ? 'active' : ''}
                            onClick={() => setKind('car')}
                        >
                            <span className="cr-kind-label">Cars</span>
                            <small>Self-drive</small>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={isBike}
                            className={isBike ? 'active' : ''}
                            onClick={() => setKind('bike')}
                        >
                            <span className="cr-kind-label">Bikes</span>
                            <small>Scooters too</small>
                        </button>
                    </div>
                    <div className="ps-reveal ps-left">
                    <p className="cr-hero-kicker">Cars &amp; bikes from community hosts</p>
                    <h1>
                        {city
                            ? `Self Drive ${isBike ? 'Bike' : 'Car'} Rental in ${city.name}`
                            : isBike ? 'Bike on Rent' : 'Car on Rent'}
                    </h1>
                    <p>
                        {city
                            ? city.intro
                            : isBike
                                ? 'Self-ride bikes and scooters — city hops, weekends, your schedule. Switch to Cars anytime.'
                                : 'Self-drive cars for weekends and outer-city runs. Need two wheels? Tap Bikes above.'}
                    </p>
                    </div>

                    <form className="cr-search ps-reveal" onSubmit={handleSearch}>
                        <label className="cr-field">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                                <path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11z" stroke="currentColor" strokeWidth="1.7" />
                                <circle cx="12" cy="10" r="2.2" fill="currentColor" />
                            </svg>
                            <input
                                type="text"
                                placeholder="Location"
                                aria-label="Pickup location"
                                value={location}
                                onChange={(e) => setLocation(e.target.value)}
                            />
                        </label>

                        <label className="cr-field">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                                <rect x="3.5" y="5" width="17" height="15" rx="2" stroke="currentColor" strokeWidth="1.7" />
                                <path d="M8 3.5v3M16 3.5v3M3.5 10h17" stroke="currentColor" strokeWidth="1.7" />
                            </svg>
                            <input ref={startDateInput} type="date" aria-label="Pickup date" value={startDate} min={today} required
                                onChange={(e) => {
                                    const date = e.target.value;
                                    setStartDate(date);
                                    if (date && date >= endDate) setEndDate(nextRentalDate(date));
                                }}
                            />
                            <span className="cr-date-sep">–</span>
                            <input type="date" aria-label="Return date" value={endDate} min={nextRentalDate(startDate) || today} required onChange={(e) => setEndDate(e.target.value)} />
                        </label>

                        <div className="cr-field cr-price-field">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                                <path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                            <div className="cr-slider-wrap">
                                <div className="cr-slider-head">
                                    <span>Price Range</span>
                                    <strong className="cr-slider-value">
                                        {priceLabel}
                                        {(minPrice > 0 || Number.isFinite(maxPrice)) && <em>/day</em>}
                                    </strong>
                                </div>
                                <div className="cr-dual-range">
                                    <div className="cr-range-track" aria-hidden="true">
                                        <div
                                            className="cr-range-fill"
                                            style={{
                                                left: `${((priceMin - 50) / 450) * 100}%`,
                                                width: `${((priceMax - priceMin) / 450) * 100}%`,
                                            }}
                                        />
                                    </div>
                                    <input
                                        type="range"
                                        min="50"
                                        max="500"
                                        step="10"
                                        value={priceMin}
                                        aria-label="Minimum price per day"
                                        aria-valuetext={minLabel}
                                        style={{ zIndex: priceMin > priceMax - 80 ? 5 : 3 }}
                                        onChange={(e) => setPriceMin(Math.min(Number(e.target.value), priceMax - 10))}
                                    />
                                    <input
                                        type="range"
                                        min="50"
                                        max="500"
                                        step="10"
                                        value={priceMax}
                                        aria-label="Maximum price per day"
                                        aria-valuetext={maxLabel}
                                        style={{ zIndex: 4 }}
                                        onChange={(e) => setPriceMax(Math.max(Number(e.target.value), priceMin + 10))}
                                    />
                                </div>
                                <div className="cr-slider-ends">
                                    <span>No minimum</span>
                                    <span>No maximum</span>
                                </div>
                            </div>
                        </div>

                        <button type="submit" className="cr-search-btn">
                            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
                                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
                                <path d="M20 20l-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                            Search
                        </button>
                    </form>
                </div>
            </section>

            <section className="container cr-section">
                <h2 className="cr-section-title ps-reveal">Explore by type</h2>
                <div className="cr-categories">
                    {categories.map((cat, i) => (
                        <button
                            key={cat.id}
                            type="button"
                            className={`cr-cat ps-reveal ps-lift ${cat.accent} ${category === cat.id ? 'active' : ''}`}
                            style={{ '--ps-delay': `${i * 85}ms` }}
                            onClick={() => setCategory((c) => (c === cat.id ? '' : cat.id))}
                        >
                            <span className="cr-cat-icon"><CategoryIcon type={cat.icon} /></span>
                            <span className="cr-cat-label">{cat.label}</span>
                            <img
                                src={cat.thumb}
                                alt=""
                                className="cr-cat-thumb"
                                loading="lazy"
                                width={STOCK_IMG_SIZE.catThumb.width}
                                height={STOCK_IMG_SIZE.catThumb.height}
                            />
                        </button>
                    ))}
                </div>
            </section>

            <section className="container cr-section cr-available">
                <div className="cr-available-head ps-reveal">
                    <h2 className="cr-section-title">Available {isBike ? 'Bikes' : 'Cars'}</h2>
                    <div className="cr-sorts" role="group" aria-label="Sort filters">
                        <button
                            type="button"
                            className={sortBy.startsWith('price') ? 'active' : ''}
                            onClick={() => setSortBy((s) => (s === 'price' ? 'price-desc' : 'price'))}
                        >
                            Price
                        </button>
                        <button type="button" className="muted" disabled>Distance</button>
                        <button type="button" className="muted" disabled>Rating</button>
                    </div>
                </div>

                {loadError && <p className="cr-demo-note">{loadError}</p>}

                {loading ? (
                    <div className="cr-grid">
                        {Array.from({ length: 4 }).map((_, i) => (
                            <div key={i} className="cr-card cr-skeleton" />
                        ))}
                    </div>
                ) : listings.length === 0 && !loadError ? (
                    <div className="cr-empty">
                        <h3>No {nounPlural} available for this search</h3>
                        <p>Try different dates or choose another pickup location.</p>
                        {otherPickupLocations.length > 0 && (
                            <div className="cr-empty-actions" aria-label="Other pickups for the selected dates">
                                {otherPickupLocations.map((pickup) => (
                                    <button key={pickup} type="button" className="cr-host-btn" onClick={() => { setLocation(pickup); fetchListings(pickup); }}>
                                        Search {pickup} for these dates
                                    </button>
                                ))}
                            </div>
                        )}
                        <div className="cr-empty-actions">
                            <button type="button" className="cr-host-btn" onClick={() => startDateInput.current?.focus()}>
                                Change dates
                            </button>
                            <button
                                type="button"
                                className="cr-book"
                                onClick={() => setKind(isBike ? 'car' : 'bike')}
                            >
                                Browse {isBike ? 'cars' : 'bikes'}
                            </button>
                            {location.trim() && (
                                <button type="button" className="cr-host-btn" onClick={() => { setLocation(''); fetchListings(''); }}>
                                    Show all pickup locations
                                </button>
                            )}
                            <Link to="/become-a-host/" className="cr-host-btn">List your {noun}</Link>
                        </div>
                    </div>
                ) : loadError ? null : filtered.length === 0 ? (
                    <div className="cr-empty">
                        <h3>No {nounPlural} match these filters</h3>
                        <p>Clear the category or widen the price range.</p>
                        <button type="button" className="cr-book" onClick={() => { setCategory(''); setPriceMin(50); setPriceMax(500); }}>
                            Reset filters
                        </button>
                    </div>
                ) : (
                    <div className="cr-grid">
                        {filtered.map((listing, index) => {
                            const v = listing.vehicle;
                            const image = v.images?.[0] || fallbacks[index % fallbacks.length];
                            const glow = index % 3 === 0 ? 'glow-teal' : 'glow-orange';
                            const title = `${v.make} ${v.model}`.toUpperCase();
                            const seatLabel = isBike
                                ? `${v.seats || 2}-seater`
                                : `${v.seats || 4} Seats`;
                            const gearLabel = isBike
                                ? (v.transmission === 'Manual' ? 'Geared' : (v.transmission || 'Automatic'))
                                : (v.transmission || 'Automatic');
                            return (
                                <article key={listing.id} className={`cr-card ${glow} ps-reveal ps-image-reveal ps-lift`} style={{ '--ps-delay': `${(index % 4) * 90}ms` }}>
                                    <div className="cr-card-media">
                                        <img
                                            src={image}
                                            alt={title}
                                            loading="lazy"
                                            width={STOCK_IMG_SIZE.cardCover.width}
                                            height={STOCK_IMG_SIZE.cardCover.height}
                                        />
                                        {isBike && (
                                            <span className="cr-card-type">
                                                {v.type === 'SCOOTER' ? 'Scooter' : 'Bike'}
                                            </span>
                                        )}
                                    </div>
                                    <div className="cr-card-body">
                                        <h3>{title}</h3>
                                        <div className="cr-specs">
                                            <span>{gearLabel}</span>
                                            <span>{seatLabel}</span>
                                            <span>{v.fuelType || 'Petrol'}</span>
                                        </div>
                                        {isBike && (
                                            <p className="cr-helmet-note">Helmet recommended · Valid DL required</p>
                                        )}
                                        <div className="cr-host-row">
                                            {listing.host?.avatarUrl
                                                ? <img src={listing.host.avatarUrl} alt={listing.host.name} className="cr-avatar" />
                                                : <div className="cr-avatar fallback">{listing.host?.name?.[0] || '?'}</div>
                                            }
                                            <span>
                                                {listing.host?.businessProfile?.hostType === 'RENTAL_SHOP' ? listing.host.businessProfile.businessName : (listing.host?.name || 'Host')}
                                                {listing.host?.businessProfile?.hostType === 'RENTAL_SHOP' && listing.host.businessProfile.status === 'APPROVED' && <small> · Verified rental business</small>}
                                                {listing.host?.averageRating != null && (
                                                    <em className="cr-host-rating">
                                                        {' '}★ {listing.host.averageRating}
                                                        {listing.host.reviewCount ? ` (${listing.host.reviewCount})` : ''}
                                                    </em>
                                                )}
                                            </span>
                                            <strong className="cr-price">
                                                {formatMoney(listing.pricePerDay, listing.currency)}/day
                                                {feePercent > 0 && <small className="cr-fee-note">+{feePercent}% service fee</small>}
                                            </strong>
                                        </div>
                                        <div className="cr-actions">
                                            <button type="button" className="cr-book" onClick={() => handleBook(listing)}>
                                                {isBike ? 'Request bike' : 'Book Now'}
                                            </button>
                                            <Link to={`/profile/${listing.host?.id}`} className="cr-host-btn">
                                                Host Profile
                                            </Link>
                                        </div>
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                )}
            </section>

            {city?.getaways?.length > 0 && (
                <section className="container cr-getaways" aria-labelledby="cr-getaways-title">
                    <h2 id="cr-getaways-title">Weekend getaways from {city.name} by car</h2>
                    <p className="cr-getaways-lead">
                        Pick up a self-drive car in {city.name} and split the fuel and rental with friends.
                        Distances are approximate one-way drives.
                    </p>
                    <ul className="cr-getaways-grid">
                        {city.getaways.map((g) => (
                            <li key={g.name} className="cr-getaway">
                                <strong>{g.name}</strong>
                                <span className="cr-getaway-meta">~{g.km} km · ~{g.hours} h</span>
                                <span className="cr-getaway-note">{g.note}</span>
                                <span className="cr-getaway-links">
                                    <Link to={`/explore?mode=planner&destination=${encodeURIComponent(g.name)}`}>Plan trip</Link>
                                    {g.citySlug && <Link to={`/rentals/${g.citySlug}/`}>Cars in {g.name}</Link>}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            <div className="container cr-host-cta ps-reveal ps-scale">
                <Link to="/become-a-host/">Host a car or bike</Link>
            </div>

            <TermsAcceptanceModal
                isOpen={termsOpen}
                policyType="RENTAL_TERMS"
                onAccept={handleTermsAccept}
                onClose={() => { setTermsOpen(false); setPendingListing(null); }}
                loading={termsLoading}
            />
        </div>
    );
}
