import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { savedPlacesApi } from '../api/index.js';
import { useAuthStore } from '../store/authStore.js';

export default function SavedPlacesPage() {
    const user = useAuthStore((state) => state.user);
    const [places, setPlaces] = useState([]);
    const [loading, setLoading] = useState(Boolean(user));
    useEffect(() => {
        if (!user) return;
        savedPlacesApi.list().then(({ data }) => setPlaces(data.data || []))
            .catch((error) => toast.error(error.response?.data?.message || 'Could not load your saved places.'))
            .finally(() => setLoading(false));
    }, [user]);
    const remove = async (place) => {
        try { await savedPlacesApi.remove(place.id); setPlaces((items) => items.filter((item) => item.id !== place.id)); }
        catch (error) { toast.error(error.response?.data?.message || 'Could not remove this place.'); }
    };
    return <main className="container page-atmosphere" style={{ minHeight: '65vh', paddingBlock: '2rem' }}>
        <h1>My saved places</h1><p className="text-muted">Places you saved from Explore or travel inspiration.</p>
        {!user ? <p><Link to="/login">Sign in</Link> to see places saved across your devices.</p> : loading ? <p>Loading your map…</p> : !places.length ? <p>No saved places yet. <Link to="/explore">Explore the map</Link> and save places you like.</p> : <div className="grid grid-2">{places.map((place) => <article className="card" key={place.id} style={{ padding: '1rem' }}>
            <h2>{place.name}</h2><p>{place.address}</p>{place.rating != null && <p>★ {place.rating}</p>}
            <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}><a className="btn btn-ghost btn-sm" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.address || ''}`)}`}>Open in Maps</a><button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(place)}>Remove</button></div>
        </article>)}</div>}
    </main>;
}
