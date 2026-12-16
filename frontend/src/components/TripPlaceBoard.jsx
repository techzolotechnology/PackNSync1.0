import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { tripPlaceBoardApi } from '../api/index.js';
import { getTripSocket } from '../utils/tripSocket.js';
import LocationAutocomplete from './LocationAutocomplete.jsx';
import TripSavedMediaImport from './TripSavedMediaImport.jsx';
import './TripPlaceBoard.css';

const emptyDraft = { title: '', location: '', description: '', dayNumber: '1', lat: null, lng: null };

export default function TripPlaceBoard({ trip, user, canParticipate, isOrganizer }) {
    const [ideas, setIdeas] = useState([]);
    const [draft, setDraft] = useState(emptyDraft);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [commentDrafts, setCommentDrafts] = useState({});

    const refresh = useCallback(async () => {
        try {
            const res = await tripPlaceBoardApi.list(trip.id);
            setIdeas(res.data.data || []);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not load group place ideas.');
        } finally {
            setLoading(false);
        }
    }, [trip.id]);

    useEffect(() => { refresh(); }, [refresh]);

    useEffect(() => {
        if (!user?.id || !canParticipate) return undefined;
        const socket = getTripSocket(user.id);
        if (!socket) return undefined;
        const join = () => socket.emit('join_trip_room', trip.id);
        const onUpdate = (event) => { if (event?.tripId === trip.id) refresh(); };
        if (socket.connected) join();
        socket.on('connect', join);
        socket.on('trip_place_ideas_updated', onUpdate);
        return () => {
            socket.off('connect', join);
            socket.off('trip_place_ideas_updated', onUpdate);
            if (socket.connected) socket.emit('leave_trip_room', trip.id);
        };
    }, [trip.id, user?.id, canParticipate, refresh]);

    const submitIdea = async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
            await tripPlaceBoardApi.create(trip.id, draft);
            setDraft(emptyDraft);
            await refresh();
            toast.success('Place added to the group board.');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not add this place.');
        } finally {
            setSaving(false);
        }
    };

    const vote = async (idea) => {
        try {
            const res = await tripPlaceBoardApi.vote(trip.id, idea.id, !idea.myVote);
            setIdeas(res.data.data || []);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not save your vote.');
        }
    };

    const comment = async (event, idea) => {
        event.preventDefault();
        const body = commentDrafts[idea.id]?.trim();
        if (!body) return;
        try {
            await tripPlaceBoardApi.comment(trip.id, idea.id, body);
            setCommentDrafts((previous) => ({ ...previous, [idea.id]: '' }));
            await refresh();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not post your comment.');
        }
    };

    const remove = async (idea) => {
        try {
            await tripPlaceBoardApi.remove(trip.id, idea.id);
            await refresh();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not remove this idea.');
        }
    };

    return (
        <section className="trip-place-board" aria-labelledby="trip-place-board-title">
            <div className="trip-place-board-heading">
                <div>
                    <p className="explore-kicker">Plan together</p>
                    <h3 id="trip-place-board-title">Group place board</h3>
                </div>
                <span>{ideas.length} idea{ideas.length === 1 ? '' : 's'}</span>
            </div>
            <p className="text-muted">Suggest stops, discuss the details and vote for places the group wants to visit.</p>

            {canParticipate ? (
                <>
                <TripSavedMediaImport trip={trip} user={user} onAddPlace={async (place) => {
                    await tripPlaceBoardApi.create(trip.id, place);
                    await refresh();
                }} />
                <form className="trip-place-idea-form" onSubmit={submitIdea}>
                    <label>Place name<input maxLength="120" required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="e.g. Robber’s Cave" /></label>
                    <label>Find a location
                        <LocationAutocomplete
                            placeholder="Search a city, landmark or venue"
                            value={draft.location}
                            onChange={(location) => setDraft((prev) => ({ ...prev, location, lat: null, lng: null }))}
                            onSelect={(place) => setDraft((prev) => ({ ...prev, location: place.description, lat: place.lat, lng: place.lng }))}
                        />
                    </label>
                    <div className="trip-place-idea-fields">
                        <label>Trip day<input type="number" min="1" max="366" required value={draft.dayNumber} onChange={(e) => setDraft({ ...draft, dayNumber: e.target.value })} /></label>
                        <label>Why go? <span className="text-muted">(optional)</span><textarea maxLength="500" rows="2" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What makes this stop a good fit?" /></label>
                    </div>
                    <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Adding…' : 'Add place idea'}</button>
                </form>
                </>
            ) : (
                <p className="trip-place-board-join">{user ? 'Join the trip and get approved to add ideas, comment and vote.' : 'Sign in and join this trip to add ideas, comment and vote.'}</p>
            )}

            {loading ? <p className="text-muted">Loading place ideas…</p> : ideas.length === 0 ? (
                <p className="trip-place-board-empty">No ideas yet. Add the first place for the group.</p>
            ) : (
                <div className="trip-place-idea-list">
                    {ideas.map((idea) => (
                        <article className="trip-place-idea card" key={idea.id}>
                            <div className="trip-place-idea-topline">
                                <div>
                                    <span className="trip-place-idea-day">Day {idea.dayNumber}</span>
                                    <h4>{idea.title}</h4>
                                    {idea.location && <p className="trip-place-idea-location">📍 {idea.location}</p>}
                                </div>
                                {canParticipate && <button type="button" className={`trip-place-vote ${idea.myVote ? 'is-voted' : ''}`} onClick={() => vote(idea)} aria-pressed={idea.myVote}>
                                    {idea.myVote ? 'Voted' : 'Vote'} <strong>{idea.voteCount}</strong>
                                </button>}
                                {!canParticipate && <span className="trip-place-idea-vote-count">{idea.voteCount} vote{idea.voteCount === 1 ? '' : 's'}</span>}
                            </div>
                            {idea.description && <p>{idea.description}</p>}
                            <p className="trip-place-idea-author">Suggested by {idea.author?.name || 'Trip member'}</p>
                            {(isOrganizer || idea.authorId === user?.id) && (
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(idea)}>Remove idea</button>
                            )}
                            <div className="trip-place-comments">
                                <strong>Discussion</strong>
                                {idea.comments.map((entry) => <p key={entry.id}><b>{entry.author?.name || 'Member'}:</b> {entry.body}</p>)}
                                {canParticipate && <form onSubmit={(event) => comment(event, idea)}>
                                    <input maxLength="800" value={commentDrafts[idea.id] || ''} onChange={(e) => setCommentDrafts({ ...commentDrafts, [idea.id]: e.target.value })} placeholder="Add a comment" aria-label={`Comment on ${idea.title}`} />
                                    <button className="btn btn-ghost btn-sm" type="submit" disabled={!commentDrafts[idea.id]?.trim()}>Comment</button>
                                </form>}
                            </div>
                        </article>
                    ))}
                </div>
            )}
        </section>
    );
}
