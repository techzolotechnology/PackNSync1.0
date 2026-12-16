import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { exploreApi, savedPlacesApi } from '../api/index.js';
import ExploreMap from '../components/ExploreMap.jsx';
import AiContactFields, { initialAiContact } from '../components/AiContactFields.jsx';
import { useAuthStore } from '../store/authStore.js';
import ExplorePlanner from '../components/ExplorePlanner.jsx';
import useGoFlyMotion from '../hooks/useGoFlyMotion.js';
import { searchBrowserPlaces } from '../utils/exploreBrowserPlaces.js';
import { STOCK, STOCK_IMG_SIZE } from '../constants/stockImages.js';
import './ExplorePage.css';

const SESSION_KEY = 'packandsync.explore.chat';

function cacheChat(key, chat) {
    try {
        if (chat) sessionStorage.setItem(key, JSON.stringify(chat));
        else sessionStorage.removeItem(key);
    } catch { /* The database still keeps the chat if browser storage is unavailable. */ }
}
const FALLBACK_IMG = STOCK.explorePlace;

function PlaceCard({ place, index, selected, saved, onSelect, onToggleSave }) {
    const img = place.photoUrl || FALLBACK_IMG;
    return (
        <article
            className={`explore-place-card ps-reveal ps-image-reveal ps-lift ${selected ? 'active' : ''}`}
            style={{ '--ps-delay': `${(index % 5) * 70}ms` }}
            onClick={() => onSelect(place)}
            onKeyDown={(e) => e.key === 'Enter' && onSelect(place)}
            role="button"
            tabIndex={0}
        >
            <div className="explore-place-media">
                <img
                    src={img}
                    alt={place.name}
                    loading="lazy"
                    width={STOCK_IMG_SIZE.exploreThumb.width}
                    height={STOCK_IMG_SIZE.exploreThumb.height}
                />
                <span className="explore-place-rank">{index + 1}</span>
                {place.rating != null && (
                    <span className="explore-place-rating">
                        {place.rating}★
                        {place.userRatingsTotal != null ? ` · ${place.userRatingsTotal}` : ''}
                    </span>
                )}
            </div>
            <div className="explore-place-body">
                <h4>{place.name}</h4>
                <p className="explore-place-addr">{place.address || place.city}</p>
                {place.bestFor && (
                    <p className="explore-place-best">
                        <strong>Best for:</strong> {place.bestFor}
                    </p>
                )}
                <p className="explore-place-reason">{place.reason}</p>
                <div className="explore-place-meta">
                    {place.distanceKm != null && <span>{place.distanceKm} km</span>}
                    {place.fitScore != null && <span>Fit {place.fitScore}/10</span>}
                    {place.hours && <span>{place.hours}</span>}
                    {place.priceLevel != null && (
                        <span>{'₹'.repeat(Math.min(4, Math.max(1, place.priceLevel + 1)))}</span>
                    )}
                </div>
                <div className="explore-place-actions">
                    <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={(e) => {
                            e.stopPropagation();
                            onToggleSave(place);
                        }}
                    >
                        {saved ? 'Saved' : 'Save'}
                    </button>
                    <a
                        className="btn btn-ghost btn-sm"
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${place.name} ${place.address || ''}`)}`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(e) => e.stopPropagation()}
                    >
                        Maps
                    </a>
                </div>
            </div>
        </article>
    );
}

export default function ExplorePage() {
    const user = useAuthStore((state) => state.user);
    return <ExploreChatPage key={user?.id || 'guest'} user={user} />;
}

function ExploreChatPage({ user }) {
    const [searchParams] = useSearchParams();
    // Deep links from destination pages: /explore?mode=planner&destination=Bali
    const initialDestination = searchParams.get('destination') || '';
    const [mode, setMode] = useState(() => (searchParams.get('mode') === 'planner' || initialDestination ? 'planner' : 'chat')); // chat | planner
    const cacheKey = `${SESSION_KEY}.${user?.id || 'guest'}`;
    const [sessionId, setSessionId] = useState('');
    const [contact, setContact] = useState(() => initialAiContact(user));
    const [quota, setQuota] = useState(null);
    const [opening, setOpening] = useState(true);
    const [openError, setOpenError] = useState('');
    const [retryCount, setRetryCount] = useState(0);
    const [messages, setMessages] = useState([]);
    const [places, setPlaces] = useState([]);
    const [planPlaces, setPlanPlaces] = useState([]);
    const [intent, setIntent] = useState(null);
    const [selectedId, setSelectedId] = useState(null);
    const [saved, setSaved] = useState([]);
    const [input, setInput] = useState('');
    const [examples, setExamples] = useState([]);
    const [loading, setLoading] = useState(false);
    const [coords, setCoords] = useState(null);
    const threadRef = useRef(null);
    const motionRef = useRef(null);
    useGoFlyMotion(motionRef, [messages, places, planPlaces, mode, loading]);

    const mapPlaces = mode === 'planner' ? planPlaces : places;

    useEffect(() => {
        exploreApi.getExamples().then((res) => setExamples(res.data.data || [])).catch(() => {});
    }, []);

    useEffect(() => {
        if (user?.id) {
            let active = true;
            const syncSavedPlaces = async () => {
                try {
                    const guestPlaces = JSON.parse(sessionStorage.getItem('pns.explore.saved-places') || '[]');
                    if (Array.isArray(guestPlaces)) {
                        for (const place of guestPlaces.slice(0, 100)) {
                            const placeId = place?.placeId || place?.id;
                            if (placeId && place.name) await savedPlacesApi.save({ ...place, placeId, source: 'EXPLORE' });
                        }
                        sessionStorage.removeItem('pns.explore.saved-places');
                    }
                    const { data } = await savedPlacesApi.list();
                    if (active) setSaved(data.data || []);
                } catch { /* Keep local guest saves if the account save cannot complete. */ }
            };
            syncSavedPlaces();
            return () => { active = false; };
        }
        try { setSaved(JSON.parse(sessionStorage.getItem('pns.explore.saved-places') || '[]')); } catch { setSaved([]); }
    }, [user?.id]);

    // Reuse an already-granted location so results are local without re-prompting.
    useEffect(() => {
        if (!navigator.geolocation || !navigator.permissions?.query) return;
        navigator.permissions.query({ name: 'geolocation' })
            .then((perm) => {
                if (perm.state !== 'granted') return;
                navigator.geolocation.getCurrentPosition(
                    (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
                    () => {},
                    { timeout: 8000, maximumAge: 300000 },
                );
            })
            .catch(() => {});
    }, []);

    const requestLocation = async ({ silent = false } = {}) => {
        if (!navigator.geolocation) {
            if (!silent) toast.error('This browser cannot share location.');
            return null;
        }
        try {
            const pos = await new Promise((resolve, reject) => {
                navigator.geolocation.getCurrentPosition(resolve, reject, {
                    enableHighAccuracy: true,
                    timeout: 10000,
                    maximumAge: 300000,
                });
            });
            const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setCoords(next);
            if (!silent) toast.success('Using your location for nearby results.');
            return next;
        } catch {
            if (!silent) toast.error('Allow location access, or name a city like “in Bangalore”.');
            return null;
        }
    };

    useEffect(() => {
        let active = true;
        if (!user?.id) cacheChat(cacheKey, null);
        exploreApi.getCurrentChat()
            .then((res) => {
                if (!active) return;
                const { session, quota: remaining } = res.data.data;
                setQuota(remaining);
                if (session) {
                    setSessionId(session.id);
                    setMessages(session.messages);
                    setIntent(session.intent);
                    cacheChat(cacheKey, session);
                } else {
                    cacheChat(cacheKey, null);
                }
            })
            .catch((error) => {
                if (active) setOpenError(error.response?.data?.message || 'Could not open Explore chat.');
            })
            .finally(() => { if (active) setOpening(false); });
        return () => { active = false; };
    }, [cacheKey, retryCount, user?.id]);

    useEffect(() => {
        if (!quota || quota.remaining > 0) return;
        const refresh = () => {
            if (Date.now() < Date.parse(quota.resetsAt)) return;
            exploreApi.getCurrentChat().then(({ data }) => setQuota(data.data.quota)).catch(() => {});
        };
        const interval = setInterval(refresh, 60_000);
        window.addEventListener('focus', refresh);
        return () => {
            clearInterval(interval);
            window.removeEventListener('focus', refresh);
        };
    }, [quota]);

    const startChat = async (event) => {
        event.preventDefault();
        setLoading(true);
        setOpenError('');
        try {
            const { session, quota: remaining } = (await exploreApi.startChat(contact)).data.data;
            setSessionId(session.id);
            setQuota(remaining);
            cacheChat(cacheKey, session);
            setContact(initialAiContact(user));
        } catch (error) {
            setOpenError(error.response?.data?.message || 'Could not start this chat. Try again.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (threadRef.current) {
            threadRef.current.scrollTop = threadRef.current.scrollHeight;
        }
    }, [messages, loading]);

    const onPlanPlaces = useCallback((list) => {
        setPlanPlaces(list || []);
        if (list?.[0]?.id) setSelectedId(list[0].id);
    }, []);

    const send = async (text = input) => {
        const q = String(text || '').trim();
        if (!q) return toast.error('Type a message.');
        if (!sessionId || loading || quota?.remaining === 0) return;
        setInput('');
        setLoading(true);

        setMessages((prev) => [
            ...prev,
            { id: `local-${Date.now()}`, role: 'user', content: q, createdAt: new Date().toISOString() },
        ]);

        try {
            let origin = coords;
            if (!origin && /\bnear me\b|\bnearby\b|\baround me\b/i.test(q)) {
                origin = await requestLocation();
            }

            const res = await exploreApi.chat(q, {
                sessionId: sessionId || undefined,
                lat: origin?.lat,
                lng: origin?.lng,
                limit: 5,
            });
            const data = res.data.data || {};
            const s = data.session;
            let thread = s?.messages || [];
            let list = data.places || [];
            setQuota(data.quota);
            if (s) cacheChat(cacheKey, s);
            if (!list.length && data.fallbackUrl) {
                list = await searchBrowserPlaces(data.fallbackUrl, {
                    location: data.intent?.city ? null : origin,
                    budget: data.intent?.intents?.includes('budget'),
                });
                if (list.length && thread.at(-1)?.role === 'assistant') {
                    thread = [...thread.slice(0, -1), {
                        ...thread.at(-1),
                        content: `Found ${list.length} ${list.length === 1 ? 'place' : 'places'} on Google Maps. Tap a card to see its location.`,
                        places: list,
                    }];
                }
            }
            if (s?.id) {
                setSessionId(s.id);
                setMessages((previous) => {
                    const previousCards = new Map(previous.filter((entry) => entry.places?.length).map((entry) => [entry.id, entry]));
                    return thread.map((entry, index) => {
                        if (index === thread.length - 1 && list.length) return { ...entry, places: list };
                        return previousCards.get(entry.id) || entry;
                    });
                });
            }
            setPlaces(list);
            setIntent(data.intent || null);
            setSelectedId(list[0]?.id || null);
        } catch (err) {
            const message = err.response?.data?.message || 'Could not reach Explore. Try sending your message again.';
            setInput(q);
            if (err.response?.data?.code === 'AI_LIMIT_REACHED') setQuota((current) => current && { ...current, remaining: 0 });
            setMessages((prev) => [
                ...prev.filter((entry) => !entry.id.startsWith('local-')),
                {
                    id: `err-${Date.now()}`,
                    role: 'assistant',
                    content: message,
                    createdAt: new Date().toISOString(),
                },
            ]);
        } finally {
            setLoading(false);
        }
    };

    const clearChat = async () => {
        setLoading(true);
        try {
            const { session, quota: remaining } = (await exploreApi.clearChat(sessionId)).data.data;
            setSessionId(session.id);
            setQuota(remaining);
            cacheChat(cacheKey, session);
            setMessages([]);
            setPlaces([]);
            setIntent(null);
            setSelectedId(null);
            toast.success('New chat started.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not clear chat.');
        } finally {
            setLoading(false);
        }
    };

    const toggleSave = async (place) => {
        const placeId = place.placeId || place.id;
        const exists = saved.some((item) => item.placeId === placeId || item.id === placeId);
        try {
            if (user?.id) {
                if (exists) {
                    const existing = saved.find((item) => item.placeId === placeId || item.id === placeId);
                    if (existing?.id && existing.userId) await savedPlacesApi.remove(existing.id);
                    else toast('This place is already on your saved map.');
                } else await savedPlacesApi.save({ ...place, placeId, source: 'EXPLORE' });
                setSaved((await savedPlacesApi.list()).data.data || []);
            } else {
                const next = exists ? saved.filter((item) => (item.placeId || item.id) !== placeId) : [...saved.filter((item) => (item.placeId || item.id) !== placeId), { ...place, placeId }];
                setSaved(next);
                sessionStorage.setItem('pns.explore.saved-places', JSON.stringify(next));
                if (!exists) toast('Saved in this browser. Sign in to keep it across devices.');
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not update your saved map.');
        }
    };

    return (
        <div className="explore-page page-atmosphere page-enter" ref={motionRef}>
            <aside className="explore-side">
                <div className="explore-mode-tabs ps-reveal">
                    <button
                        type="button"
                        className={mode === 'chat' ? 'active' : ''}
                        onClick={() => setMode('chat')}
                    >
                        Place chat
                    </button>
                    <button
                        type="button"
                        className={mode === 'planner' ? 'active' : ''}
                        onClick={() => setMode('planner')}
                    >
                        Trip planner
                    </button>
                </div>

                {mode === 'planner' ? (
                    <ExplorePlanner
                        initialDestination={initialDestination}
                        onPlanPlaces={onPlanPlaces}
                        selectedId={selectedId}
                        onSelectStop={(stop) => setSelectedId(stop.id)}
                    />
                ) : (
                    <>
                        <header className="explore-side-head ps-reveal ps-left">
                            <div className="explore-side-top">
                                <div>
                                    <p className="explore-kicker">Explore chat</p>
                                    <h1 className="font-display">Ask the map</h1>
                                </div>
                                <div style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
                                    <Link className="explore-clear" to="/saved-places">Saved places</Link>
                                    <button type="button" className="explore-clear" onClick={clearChat} disabled={loading || !sessionId}>New chat</button>
                                </div>
                            </div>
                            <p>
                                Find places and refine your search by neighbourhood, budget, or vibe.
                            </p>
                        </header>

                        {opening && <p className="explore-empty" role="status">Opening chat…</p>}
                        {!opening && !sessionId && (
                            <div className="explore-empty explore-chat-contact">
                                {openError && <p role="alert">{openError}</p>}
                                {quota ? (
                                    <form onSubmit={startChat}>
                                        <AiContactFields contact={contact} onChange={setContact} disabled={loading} />
                                        <button type="submit" className="btn btn-primary" disabled={loading}>
                                            {loading ? 'Starting…' : 'Start chat'}
                                        </button>
                                    </form>
                                ) : (
                                    <button type="button" className="btn btn-secondary" onClick={() => {
                                        setOpenError('');
                                        setOpening(true);
                                        setRetryCount((count) => count + 1);
                                    }}>Retry</button>
                                )}
                            </div>
                        )}

                        {sessionId && (
                            <>
                                <div className="explore-thread" ref={threadRef}>
                                    {messages.length === 0 && (
                                        <div className="explore-empty">
                                            <p>Try a vibe, then refine — e.g. “cheaper” or “closer to Indiranagar”.</p>
                                            <div className="explore-examples">
                                                {examples.slice(0, 4).map((ex) => (
                                                    <button key={ex} type="button" disabled={loading || quota?.remaining === 0} onClick={() => send(ex)}>
                                                        {ex}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {messages.map((m) => (
                                        <div key={m.id} className={`explore-bubble ps-reveal ${m.role === 'user' ? 'ps-right' : 'ps-left'} ${m.role}`}>
                                            <p>{m.content}</p>
                                            {m.role === 'assistant' && m.fallbackUrl?.startsWith('https://www.google.com/maps/search/?') && (
                                                <a className="btn btn-ghost btn-sm explore-fallback-link" href={m.fallbackUrl} target="_blank" rel="noreferrer">
                                                    Open search in Google Maps ↗
                                                </a>
                                            )}
                                            {m.role === 'assistant' && m.places?.length > 0 && (
                                                <div className="explore-bubble-places">
                                                    {m.places.map((place, index) => (
                                                        <PlaceCard
                                                            key={`${m.id}-${place.id}`}
                                                            place={place}
                                                            index={index}
                                                            selected={selectedId === place.id}
                                                            saved={saved.some((p) => (p.placeId || p.id) === (place.placeId || place.id))}
                                                            onSelect={(p) => setSelectedId(p.id)}
                                                            onToggleSave={toggleSave}
                                                        />
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    ))}

                                    {loading && (
                                        <div className="explore-bubble assistant">
                                            <p>Thinking & searching places…</p>
                                        </div>
                                    )}
                                </div>

                                {intent && (
                                    <div className="explore-intent">
                                        {intent.city && <span>{intent.city}</span>}
                                        {(intent.intents || []).map((i) => (
                                            <span key={i}>{i}</span>
                                        ))}
                                    </div>
                                )}

                                {places.length > 0 && messages.every((m) => !m.places?.length) && (
                                    <div className="explore-latest-places">
                                        {places.map((place, index) => (
                                            <PlaceCard
                                                key={place.id}
                                                place={place}
                                                index={index}
                                                selected={selectedId === place.id}
                                                saved={saved.some((p) => (p.placeId || p.id) === (place.placeId || place.id))}
                                                onSelect={(p) => setSelectedId(p.id)}
                                                onToggleSave={toggleSave}
                                            />
                                        ))}
                                    </div>
                                )}

                                {quota && (
                                    <p className="explore-geo-row ai-remaining" role="status">
                                        {quota.remaining} of {quota.limit} AI messages left today · Resets at midnight IST
                                    </p>
                                )}
                                <div className="explore-geo-row">
                                    <button
                                        type="button"
                                        className={`explore-geo-btn ${coords ? 'active' : ''}`}
                                        onClick={() => (coords ? setCoords(null) : requestLocation())}
                                    >
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                            <path d="M12 21s7-5.2 7-11a7 7 0 1 0-14 0c0 5.8 7 11 7 11z" stroke="currentColor" strokeWidth="1.8" />
                                            <circle cx="12" cy="10" r="2.2" fill="currentColor" />
                                        </svg>
                                        {coords ? 'Using your location' : 'Use my location'}
                                    </button>
                                    <span className="explore-geo-hint">
                                        {coords ? 'Tap to turn off' : 'Or name a city in your message'}
                                    </span>
                                </div>

                                <form
                                    className="explore-composer"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        send();
                                    }}
                                >
                                    <textarea
                                        rows={2}
                                        value={input}
                                        onChange={(e) => setInput(e.target.value)}
                                        placeholder='e.g. “quiet romantic drinks in Bangalore”'
                                        disabled={loading || quota?.remaining === 0}
                                        aria-label="Your message"
                                        maxLength={500}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && !e.shiftKey) {
                                                e.preventDefault();
                                                send();
                                            }
                                        }}
                                    />
                                    <button type="submit" className="btn btn-primary" disabled={loading || !input.trim() || quota?.remaining === 0}>
                                        Send
                                    </button>
                                </form>

                                {saved.length > 0 && (
                                    <div className="explore-saved">
                                        <h2>Saved ({saved.length})</h2>
                                        <ol>
                                            {saved.map((p) => (
                                                <li key={p.id}>{p.name}</li>
                                            ))}
                                        </ol>
                                        <Link to="/trips/create" className="btn btn-primary w-full">
                                            Post as Travel Together trip
                                        </Link>
                                    </div>
                                )}
                            </>
                        )}
                    </>
                )}
            </aside>

            <section className="explore-map-pane ps-reveal ps-right" aria-label="Map results">
                <ExploreMap
                    places={mapPlaces}
                    selectedId={selectedId}
                    onSelect={(p) => setSelectedId(p.id)}
                />
            </section>
        </div>
    );
}
