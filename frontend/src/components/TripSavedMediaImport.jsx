import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { savedPlacesApi, tripPlaceBoardApi } from '../api/index.js';
import { getTripSocket } from '../utils/tripSocket.js';

export default function TripSavedMediaImport({ trip, user, onAddPlace }) {
    const [items, setItems] = useState([]);
    const [text, setText] = useState('');
    const [sourceUrl, setSourceUrl] = useState('');
    const [image, setImage] = useState(null);
    const [dayNumber, setDayNumber] = useState('1');
    const [loading, setLoading] = useState(false);
    const formRef = useRef(null);
    const tripDays = Math.max(1, Math.round((new Date(trip.endDate) - new Date(trip.startDate)) / 86400000) + 1);

    const refresh = useCallback(async () => {
        try {
            const response = await tripPlaceBoardApi.listImports(trip.id);
            setItems(response.data.data || []);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not load saved travel inspiration.');
        }
    }, [trip.id]);

    useEffect(() => { refresh(); }, [refresh]);
    useEffect(() => {
        if (!user?.id) return undefined;
        const socket = getTripSocket(user.id);
        if (!socket) return undefined;
        const onUpdate = (event) => { if (event?.tripId === trip.id) refresh(); };
        socket.on('trip_saved_media_updated', onUpdate);
        return () => socket.off('trip_saved_media_updated', onUpdate);
    }, [trip.id, user?.id, refresh]);

    const submit = async (event) => {
        event.preventDefault();
        const form = new FormData();
        form.append('text', text);
        form.append('sourceUrl', sourceUrl);
        if (image) form.append('image', image);
        setLoading(true);
        try {
            await tripPlaceBoardApi.importMedia(trip.id, form);
            setText('');
            setSourceUrl('');
            setImage(null);
            formRef.current?.reset();
            await refresh();
            toast.success('Inspiration saved and place matches found.');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not import this inspiration.');
        } finally {
            setLoading(false);
        }
    };

    const addMatch = async (item, match) => {
        try {
            await onAddPlace({
                title: match.name,
                location: match.address || trip.destination,
                description: `Saved from trip inspiration${item.sourceUrl ? `: ${item.sourceUrl}` : ''}`.slice(0, 500),
                dayNumber: Number(dayNumber),
                lat: match.lat,
                lng: match.lng,
            });
            toast.success(`${match.name} added to the group board.`);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not add this place to the board.');
        }
    };

    const saveMatch = async (match) => {
        try {
            await savedPlacesApi.save({ ...match, placeId: match.placeId || match.id, source: 'IMPORT' });
            toast.success(`${match.name} saved to your map.`);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not save this place to your map.');
        }
    };

    return (
        <details className="trip-saved-media">
            <summary>Save travel inspiration</summary>
            <p className="text-muted">Paste notes or a social post caption, or upload a screenshot. PickAndSync saves the text and matches nearby places. Social posts must be public links; their captions need to be pasted because social sites block automatic reading.</p>
            <form ref={formRef} onSubmit={submit}>
                <label>Caption or travel notes<textarea rows="3" maxLength="5000" value={text} onChange={(event) => setText(event.target.value)} placeholder="Paste a caption, itinerary note, or places you saved" /></label>
                <label>Public social post link <span className="text-muted">(optional)</span><input type="url" value={sourceUrl} onChange={(event) => setSourceUrl(event.target.value)} placeholder="https://www.instagram.com/..." /></label>
                <label>Screenshot <span className="text-muted">(optional, JPG/PNG/WEBP, max 5 MB)</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0] || null)} /></label>
                <button type="submit" className="btn btn-ghost" disabled={loading}>{loading ? 'Reading and matching…' : 'Find places from inspiration'}</button>
            </form>
            {items.length > 0 && <div className="trip-saved-media-list">
                <div className="trip-saved-media-day"><label>Day for new suggestions<input type="number" min="1" max={tripDays} value={dayNumber} onChange={(event) => setDayNumber(event.target.value)} /></label></div>
                {items.map((item) => <article className="trip-saved-media-item" key={item.id}>
                    <span className="trip-place-idea-day">{item.sourceKind.replace('_', ' ')}</span>
                    {item.imageUrl && <img className="trip-saved-media-image" src={item.imageUrl} alt="Saved trip inspiration screenshot" loading="lazy" />}
                    <p>{item.extractedText.slice(0, 260)}{item.extractedText.length > 260 ? '…' : ''}</p>
                    {item.sourceUrl && <a href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Open saved post</a>}
                    {item.matches?.length ? <ul>{item.matches.map((match) => <li key={match.placeId || match.id}>
                        <span><strong>{match.name}</strong><small>{match.address}</small></span>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => saveMatch(match)}>Save to my map</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => addMatch(item, match)}>Add to group board</button>
                    </li>)}</ul> : <span className="text-muted">No place matches found. Add more caption text and try again.</span>}
                </article>)}
            </div>}
        </details>
    );
}
