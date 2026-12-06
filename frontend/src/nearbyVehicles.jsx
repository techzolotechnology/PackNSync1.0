import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { API_BASE_URL } from './config/backend.js';
import { importGoogleMapsLibrary } from './utils/googleMapsLoader.js';
import { mediaUrl } from './utils/mediaUrl.js';
import car from '../../apps/mobile/assets/icons-3d/car.png';
import bike from '../../apps/mobile/assets/icons-3d/bike.png';
import scooter from '../../apps/mobile/assets/icons-3d/scooter.png';
import './nearbyVehicles.css';

const vehicleArt = { CAR: { image: car, label: 'Car' }, BIKE: { image: bike, label: 'Bike' }, SCOOTER: { image: scooter, label: 'Scooter' } };
const MAX_PICKUP_AREAS = 12;
const price = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const query = new URLSearchParams(window.location.search);
const city = (query.get('city') || '').trim().slice(0, 80);
const alias = (query.get('alias') || '').trim().slice(0, 80);
const lat = Number(query.get('lat'));
const lng = Number(query.get('lng'));
const centre = Number.isFinite(lat) && Number.isFinite(lng) && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98
    ? { lat, lng } : { lat: 28.4601, lng: 77.02635 };
const withinCity = (point) => Math.abs(point.lat - centre.lat) <= 0.35 && Math.abs(point.lng - centre.lng) <= 0.35;

async function fetchRentals(location, signal) {
    const params = new URLSearchParams({ location, country: 'IN' });
    for (const name of ['startDate', 'endDate']) {
        const value = query.get(name);
        if (/^\d{4}-\d{2}-\d{2}$/.test(value || '')) params.set(name, value);
    }
    const response = await fetch(`${API_BASE_URL}/rentals/listings?${params}`, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error('Could not load nearby vehicles. Please retry.');
    const body = await response.json();
    if (!Array.isArray(body.data)) throw new Error('Could not load nearby vehicles. Please retry.');
    return body.data;
}

async function resolveAreas(listings, Geocoder, signal) {
    const publicAreas = new Map();
    for (const entry of listings) {
        const name = typeof entry.location === 'string' ? entry.location.trim() : '';
        const type = entry.vehicle?.type;
        if (!name || !Object.hasOwn(vehicleArt, type) || !Number.isFinite(entry.pricePerDay)) continue;
        const key = name.toLowerCase();
        if (!publicAreas.has(key)) {
            if (publicAreas.size >= MAX_PICKUP_AREAS) continue;
            publicAreas.set(key, { name, rentals: [] });
        }
        const area = publicAreas.get(key);
        const photo = entry.vehicle.images?.find((url) => typeof url === 'string' && /^(?:https?:\/\/|\/uploads\/)/i.test(url));
        area.rentals.push({
            id: entry.id,
            name: [entry.vehicle.make, entry.vehicle.model].filter(Boolean).join(' ') || vehicleArt[type].label,
            type,
            rate: entry.pricePerDay,
            pickupArea: area.name,
            photo: mediaUrl(photo),
            description: entry.description?.trim(),
        });
    }

    const geocoder = new Geocoder();
    const positions = new Map();
    for (const area of publicAreas.values()) {
        if (signal.aborted) break;
        try {
            const { results } = await geocoder.geocode({ address: area.name, componentRestrictions: { country: 'IN' } });
            const result = results.find(({ geometry }) => withinCity(geometry.location.toJSON()));
            if (!result) continue;
            // Public pins represent pickup areas. Round the point so an address never becomes an exact pin.
            const location = result.geometry.location.toJSON();
            const point = { lat: Number(location.lat.toFixed(2)), lng: Number(location.lng.toFixed(2)) };
            const key = `${point.lat},${point.lng}`;
            if (!positions.has(key)) positions.set(key, { key, point, areas: [] });
            positions.get(key).areas.push(area);
        } catch (error) {
            if (String(error?.code || error?.message || error).includes('ZERO_RESULTS')) continue;
            throw new Error('Pickup pins could not load. Please retry.');
        }
    }
    return [...positions.values()];
}

function mountPin(map, OverlayView, LatLng, group, select) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pickup-pin';
    const rentals = group.areas.flatMap((area) => area.rentals);
    const vehicle = rentals.length === 1 ? rentals[0] : null;
    button.setAttribute('aria-label', vehicle ? `View ${vehicle.name} details` : `Show ${rentals.length} vehicles at this pickup area`);
    for (const type of new Set(rentals.map((item) => item.type))) {
        const icon = document.createElement('img');
        icon.alt = '';
        icon.src = vehicleArt[type].image;
        button.append(icon);
    }
    if (rentals.length > 1) {
        const count = document.createElement('span');
        count.textContent = String(rentals.length);
        button.append(count);
    }
    button.onclick = () => select({ group, vehicle, trigger: button });
    OverlayView.preventMapHitsAndGesturesFrom(button);
    const overlay = new OverlayView();
    overlay.onAdd = () => overlay.getPanes().overlayMouseTarget.append(button);
    overlay.draw = () => {
        const pixel = overlay.getProjection()?.fromLatLngToDivPixel(new LatLng(group.point));
        if (!pixel) return;
        button.style.left = `${pixel.x}px`;
        button.style.top = `${pixel.y}px`;
    };
    overlay.onRemove = () => button.remove();
    overlay.setMap(map);
    return overlay;
}

function VehiclePreview({ vehicle }) {
    const [photoFailed, setPhotoFailed] = useState(false);
    return <div className="vehicle-preview">
        {vehicle.photo && !photoFailed
            ? <img className="vehicle-photo" src={vehicle.photo} alt={vehicle.name} referrerPolicy="no-referrer" onError={() => setPhotoFailed(true)} />
            : <div className="vehicle-photo-placeholder"><img src={vehicleArt[vehicle.type].image} alt="" /> <span>Vehicle photo unavailable</span></div>}
        <div className="vehicle-meta"><span>{vehicleArt[vehicle.type].label} · {vehicle.pickupArea}</span><strong>{price.format(vehicle.rate)}/day</strong></div>
        <p className="vehicle-description">{vehicle.description || 'No description provided.'}</p>
    </div>;
}

function NearbyVehicles() {
    const mapNode = useRef(null);
    const panel = useRef(null);
    const [attempt, retry] = useState(0);
    const [result, setResult] = useState({ message: 'Finding nearby vehicles…' });
    const [selected, select] = useState(null);

    useEffect(() => {
        if (selected && panel.current) {
            panel.current.scrollTop = 0;
            panel.current.focus({ preventScroll: true });
        }
    }, [selected]);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        const mapElement = mapNode.current;
        let pins = [];
        let map;
        setResult({ message: 'Finding nearby vehicles…' });
        select(null);
        if (!city) {
            setResult({ message: 'Choose a city in the app to see nearby vehicles.' });
            return () => controller.abort();
        }
        const timeout = window.setTimeout(() => {
            controller.abort();
            setResult({ message: 'The vehicle map took too long to load. Please retry.', failed: true, showMap: !!map });
        }, 30_000);
        (async () => {
            try {
                const searches = alias && alias.toLowerCase() !== city.toLowerCase() ? [city, alias] : [city];
                const pages = await Promise.all(searches.map((location) => fetchRentals(location, signal)));
                const listings = [...new Map(pages.flat().map((entry) => [entry.id, entry])).values()];
                if (signal.aborted) return;
                if (!listings.length) {
                    setResult({ message: `No matching rentals near ${city} for these dates.` });
                    return;
                }
                const [maps, geocoding, core] = await Promise.all(['maps', 'geocoding', 'core'].map(importGoogleMapsLibrary));
                if (signal.aborted) return;
                if (!maps || !geocoding || !core) throw new Error('The vehicle map is unavailable. Try again or search Rentals.');
                map = new maps.Map(mapElement, { center: centre, zoom: 12, gestureHandling: 'greedy', mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false });
                const groups = await resolveAreas(listings, geocoding.Geocoder, signal);
                if (signal.aborted) return;
                const mapped = groups.reduce((sum, group) => sum + group.areas.reduce((total, area) => total + area.rentals.length, 0), 0);
                pins = groups.map((group) => mountPin(map, maps.OverlayView, core.LatLng, group, select));
                if (groups.length === 1) map.setCenter(groups[0].point);
                if (groups.length > 1) {
                    const bounds = new core.LatLngBounds();
                    groups.forEach((group) => bounds.extend(group.point));
                    map.fitBounds(bounds, 54);
                }
                setResult({ message: mapped ? `${mapped} of ${listings.length} vehicles mapped · Approximate pickup areas` : 'No pickup areas could be mapped. Search Rentals to see the listings.', showMap: true });
            } catch (error) {
                if (!signal.aborted) setResult({ message: error.message, failed: true, showMap: !!map });
            } finally {
                window.clearTimeout(timeout);
            }
        })();
        return () => {
            window.clearTimeout(timeout);
            controller.abort();
            pins.forEach((pin) => pin.setMap(null));
            mapElement.replaceChildren();
        };
    }, [attempt]);

    return <main aria-label={`Nearby vehicles${city ? ` in ${city}` : ''}`}>
        <div ref={mapNode} className="map" aria-label="Vehicle pickup areas" />
        {!selected?.vehicle && <div className={`status ${result.showMap ? 'on-map' : ''}`}>
            <p role="status">{result.message}</p>
            {result.failed && <button type="button" onClick={() => retry((n) => n + 1)}>Retry</button>}
        </div>}
        {!!selected && <section ref={panel} tabIndex={-1} className={`pickup-details${selected.vehicle ? ' pickup-details-expanded' : ''}`} aria-labelledby="pickup-heading">
            <div className="details-title">
                {selected.fromList && <button type="button" onClick={() => select({ ...selected, vehicle: null, fromList: false })} aria-label="Back to vehicles">←</button>}
                <h1 id="pickup-heading">{selected.vehicle?.name || 'Vehicles at this pickup area'}</h1>
                <button type="button" onClick={() => { select(null); selected.trigger.focus({ preventScroll: true }); }} aria-label="Close vehicles">×</button>
            </div>
            {selected.vehicle ? <VehiclePreview key={selected.vehicle.id} vehicle={selected.vehicle} />
                : selected.group.areas.map((area) => <div key={area.name}><h2>{area.name}</h2><ul>{area.rentals.map((item) => <li key={item.id}>
                    <button type="button" className="vehicle-row" onClick={() => select({ ...selected, vehicle: item, fromList: true })}>
                        <img src={vehicleArt[item.type].image} alt="" /><span>{item.name} <small>{vehicleArt[item.type].label}</small></span><strong>{price.format(item.rate)}/day</strong><b aria-hidden="true">›</b>
                    </button>
                </li>)}</ul></div>)}
        </section>}
    </main>;
}

createRoot(document.getElementById('root')).render(<NearbyVehicles />);
