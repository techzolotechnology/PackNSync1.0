import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { exploreApi } from '../api/index.js';
import { useAuthStore } from '../store/authStore.js';
import './ExplorePlanner.css';

const PREVIEW_SESSION_KEY = 'pns.explore.planner.preview-to-save';

const emptyForm = () => {
    const start = new Date();
    start.setDate(start.getDate() + 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 2);
    return {
        destination: '',
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
        pace: 'balanced',
        budget: 'mid',
        travelerType: 'friends',
        interests: [],
        notes: '',
    };
};

export default function ExplorePlanner({ onPlanPlaces, selectedId, onSelectStop, initialDestination = '' }) {
    const user = useAuthStore((s) => s.user);
    const [meta, setMeta] = useState(null);
    const [form, setForm] = useState(() => ({ ...emptyForm(), destination: initialDestination.slice(0, 120) }));
    const [plan, setPlan] = useState(null);
    const [savedList, setSavedList] = useState([]);
    const [view, setView] = useState('form'); // form | plan | list
    const [loading, setLoading] = useState(false);
    const [activeDay, setActiveDay] = useState(1);
    const [editingStopId, setEditingStopId] = useState(null);
    const [editDraft, setEditDraft] = useState({ name: '', notes: '', startTime: '', endTime: '' });

    useEffect(() => {
        exploreApi.getPlannerMeta().then((res) => setMeta(res.data.data)).catch(() => {});
    }, []);

    useEffect(() => {
        if (!user) return;
        exploreApi.listPlans()
            .then((res) => setSavedList(res.data.data || []))
            .catch(() => {});
    }, [user]);

    useEffect(() => {
        if (!user?.id) return;
        try {
            const pending = JSON.parse(sessionStorage.getItem(PREVIEW_SESSION_KEY) || 'null');
            if (!pending || Date.now() - pending.savedAt > 24 * 60 * 60 * 1000
                || !pending.form || typeof pending.form !== 'object'
                || pending.plan?.status !== 'PREVIEW' || pending.plan?.id !== null) {
                sessionStorage.removeItem(PREVIEW_SESSION_KEY);
                return;
            }
            setForm(pending.form);
            setPlan(pending.plan);
            setActiveDay(pending.plan.days?.[0]?.dayNumber || 1);
            setView('plan');
            onPlanPlaces?.(pending.plan.mapPlaces || []);
        } catch {
            sessionStorage.removeItem(PREVIEW_SESSION_KEY);
        }
    }, [user?.id, onPlanPlaces]);

    useEffect(() => {
        onPlanPlaces?.(plan?.mapPlaces || []);
    }, [plan, onPlanPlaces]);

    const interestOptions = meta?.interestSuggestions || [
        'food', 'coffee', 'nightlife', 'nature', 'shopping', 'history',
    ];

    const activeDayData = useMemo(
        () => plan?.days?.find((d) => d.dayNumber === activeDay) || plan?.days?.[0],
        [plan, activeDay],
    );

    const applyPlan = (next) => {
        setPlan(next);
        setActiveDay(next?.days?.[0]?.dayNumber || 1);
        setView('plan');
        if (next?.source?.startsWith('openai') || next?.source?.startsWith('heuristic')) {
            setMeta((current) => current && ({
                ...current,
                openaiAvailable: next.source.startsWith('openai'),
                openaiStatus: next.source.startsWith('openai') ? 'available' : current.openai ? 'unavailable' : 'unconfigured',
            }));
        }
        onPlanPlaces?.(next?.mapPlaces || []);
    };

    const toggleInterest = (tag) => {
        setForm((prev) => {
            const has = prev.interests.includes(tag);
            return {
                ...prev,
                interests: has
                    ? prev.interests.filter((t) => t !== tag)
                    : [...prev.interests, tag].slice(0, 8),
            };
        });
    };

    const generate = async (e) => {
        e?.preventDefault();
        if (!form.destination.trim()) return toast.error('Enter a destination.');
        setLoading(true);
        try {
            const res = await exploreApi.generatePlan(form);
            applyPlan(res.data.data);
            toast.success(res.data.message || 'Plan ready.');
            if (user) {
                const list = await exploreApi.listPlans();
                setSavedList(list.data.data || []);
            }
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not generate plan.');
        } finally {
            setLoading(false);
        }
    };

    const loadPlan = async (id) => {
        setLoading(true);
        try {
            const res = await exploreApi.getPlan(id);
            applyPlan(res.data.data);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not open plan.');
        } finally {
            setLoading(false);
        }
    };

    const regenerate = async (dayNumber = null) => {
        if (!plan?.id) return;
        setLoading(true);
        try {
            const res = await exploreApi.regeneratePlan(plan.id, dayNumber ? { dayNumber } : {});
            applyPlan(res.data.data);
            toast.success(res.data.message || 'Regenerated.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Regenerate failed.');
        } finally {
            setLoading(false);
        }
    };

    const savePlan = async () => {
        if (!plan) return;
        if (!user) {
            try {
                sessionStorage.setItem(PREVIEW_SESSION_KEY, JSON.stringify({ form, plan, savedAt: Date.now() }));
            } catch {
                return toast.error('Could not keep this preview for sign-in. Copy the trip details and try again.');
            }
            const next = encodeURIComponent('/explore?mode=planner');
            window.location.href = `/?auth=login&next=${next}`;
            return;
        }
        setLoading(true);
        try {
            const res = plan.id
                ? await exploreApi.savePlan(plan.id)
                : await exploreApi.savePlanPreview({ ...form, title: plan.title, summary: plan.summary, days: plan.days });
            setPlan(res.data.data);
            sessionStorage.removeItem(PREVIEW_SESSION_KEY);
            toast.success('Plan saved.');
            const list = await exploreApi.listPlans();
            setSavedList(list.data.data || []);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Save failed.');
        } finally {
            setLoading(false);
        }
    };

    const deletePlan = async () => {
        if (!plan?.id || !window.confirm('Delete this plan?')) return;
        setLoading(true);
        try {
            await exploreApi.deletePlan(plan.id);
            toast.success('Plan deleted.');
            setPlan(null);
            setView('form');
            onPlanPlaces?.([]);
            const list = await exploreApi.listPlans();
            setSavedList(list.data.data || []);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Delete failed.');
        } finally {
            setLoading(false);
        }
    };

    const beginEdit = (stop) => {
        setEditingStopId(stop.id);
        setEditDraft({
            name: stop.name || '',
            notes: stop.notes || '',
            startTime: stop.startTime || '',
            endTime: stop.endTime || '',
        });
    };

    const commitEdit = async () => {
        if (!plan?.id || !editingStopId) return;
        setLoading(true);
        try {
            const res = await exploreApi.updatePlanStop(plan.id, editingStopId, editDraft);
            applyPlan(res.data.data);
            setEditingStopId(null);
            toast.success('Stop updated.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Update failed.');
        } finally {
            setLoading(false);
        }
    };

    const removeStop = async (stopId) => {
        if (!plan?.id || !window.confirm('Remove this stop?')) return;
        setLoading(true);
        try {
            const res = await exploreApi.deletePlanStop(plan.id, stopId);
            applyPlan(res.data.data);
            toast.success('Stop removed.');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Could not remove stop.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="explore-planner">
            <div className="explore-planner-tabs">
                <button type="button" className={view === 'form' ? 'active' : ''} onClick={() => setView('form')}>
                    New plan
                </button>
                <button
                    type="button"
                    className={view === 'plan' ? 'active' : ''}
                    onClick={() => setView(plan ? 'plan' : 'form')}
                    disabled={!plan}
                >
                    Itinerary
                </button>
                <button type="button" className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>
                    Saved ({savedList.length})
                </button>
            </div>

            {view === 'form' && (
                <form className="explore-planner-form" onSubmit={generate}>
                    <p className="explore-kicker">AI trip planner</p>
                    <h2 className="font-display">Build your days</h2>
                    <p className="explore-planner-lead">
                        Destination, dates, pace, budget, and traveler type → ordered day plans.
                        {meta && (
                            <span>
                                {' '}· {meta.openaiAvailable
                                    ? 'AI planning available'
                                    : meta.openaiStatus === 'unavailable'
                                        ? 'AI temporarily unavailable · starter suggestions shown'
                                        : meta.openai
                                            ? 'AI provider configured · availability not yet confirmed'
                                            : 'starter suggestions'}
                                {meta.googlePlaces ? ' · Google Maps place matching when available' : ' · map place matching unavailable'}
                            </span>
                        )}
                    </p>

                    <label>
                        Destination
                        <input
                            value={form.destination}
                            onChange={(e) => setForm({ ...form, destination: e.target.value })}
                            placeholder="e.g. Coorg, Goa, Jaipur"
                            required
                            maxLength={120}
                        />
                    </label>

                    <div className="explore-planner-row">
                        <label>
                            Start
                            <input
                                type="date"
                                value={form.startDate}
                                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                                required
                            />
                        </label>
                        <label>
                            End
                            <input
                                type="date"
                                value={form.endDate}
                                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                                required
                            />
                        </label>
                    </div>

                    <label>
                        Pace
                        <select value={form.pace} onChange={(e) => setForm({ ...form, pace: e.target.value })}>
                            <option value="relaxed">Relaxed — fewer stops</option>
                            <option value="balanced">Balanced</option>
                            <option value="packed">Packed — more stops</option>
                        </select>
                    </label>

                    <label>
                        Budget
                        <select value={form.budget} onChange={(e) => setForm({ ...form, budget: e.target.value })}>
                            <option value="budget">Budget</option>
                            <option value="mid">Mid-range</option>
                            <option value="luxury">Luxury</option>
                        </select>
                    </label>

                    <label>
                        Traveler type
                        <select
                            value={form.travelerType}
                            onChange={(e) => setForm({ ...form, travelerType: e.target.value })}
                        >
                            {(meta?.travelerTypes || ['solo', 'couple', 'family', 'friends', 'work', 'backpacker']).map((t) => (
                                <option key={t} value={t}>{t}</option>
                            ))}
                        </select>
                    </label>

                    <div className="explore-planner-interests">
                        <span>Interests</span>
                        <div>
                            {interestOptions.map((tag) => (
                                <button
                                    key={tag}
                                    type="button"
                                    className={form.interests.includes(tag) ? 'on' : ''}
                                    onClick={() => toggleInterest(tag)}
                                >
                                    {tag}
                                </button>
                            ))}
                        </div>
                    </div>

                    <label>
                        Notes (optional)
                        <textarea
                            rows={2}
                            value={form.notes}
                            onChange={(e) => setForm({ ...form, notes: e.target.value })}
                            placeholder="No early mornings, vegetarian, near beach…"
                            maxLength={500}
                        />
                    </label>

                    <button type="submit" className="btn btn-primary w-full" disabled={loading}>
                        {loading ? 'Generating…' : 'Generate itinerary'}
                    </button>
                </form>
            )}

            {view === 'list' && (
                <div className="explore-planner-list">
                    <h2 className="font-display">Your plans</h2>
                    {savedList.length === 0 ? (
                        <p className="muted">No plans yet — generate one from New plan.</p>
                    ) : (
                        savedList.map((p) => (
                            <button
                                key={p.id}
                                type="button"
                                className="explore-plan-row"
                                onClick={() => loadPlan(p.id)}
                                disabled={loading}
                            >
                                <strong>{p.title}</strong>
                                <span>
                                    {p.destination} · {p.dayCount} days · {p.status}
                                </span>
                                <span className="muted">
                                    Updated {p.updatedAt ? format(new Date(p.updatedAt), 'MMM d') : ''}
                                </span>
                            </button>
                        ))
                    )}
                </div>
            )}

            {view === 'plan' && plan && (
                <div className="explore-planner-result">
                    <header className="explore-planner-result-head">
                        <div>
                            <p className="explore-kicker">{plan.status} · {plan.source || 'plan'}</p>
                            <h2 className="font-display">{plan.title}</h2>
                            <p className="muted">{plan.summary}</p>
                            <p className="muted">Schedule times are suggestions. Confirm venue hours and travel times before your trip.</p>
                            <p className="muted">
                                {plan.destination} · {plan.travelerType} · {plan.pace} · {plan.budget}
                            </p>
                        </div>
                    </header>

                    <div className="explore-planner-actions">
                        <button type="button" className="btn btn-primary btn-sm" onClick={savePlan} disabled={loading || plan.status === 'SAVED'}>
                            {plan.status === 'SAVED' ? 'Saved' : (!user ? 'Sign in to save' : 'Save plan')}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => regenerate()} disabled={loading || !plan.id}>
                            Regenerate all
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setView('form')} disabled={loading}>
                            New
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={deletePlan} disabled={loading || !plan.id}>
                            Delete
                        </button>
                    </div>

                    <div className="explore-day-tabs">
                        {plan.days?.map((d) => (
                            <button
                                key={d.id || d.dayNumber}
                                type="button"
                                className={activeDay === d.dayNumber ? 'active' : ''}
                                onClick={() => setActiveDay(d.dayNumber)}
                            >
                                Day {d.dayNumber}
                            </button>
                        ))}
                    </div>

                    {activeDayData && (
                        <section className="explore-day-panel">
                            <div className="explore-day-panel-head">
                                <div>
                                    <h3>{activeDayData.title}</h3>
                                    {activeDayData.summary && (
                                        <ul className="explore-day-summary">
                                            {String(activeDayData.summary).split(/\r?\n|(?<=[.!?])\s+/).map((point) => point.replace(/^[-•*]\s*/, '').trim()).filter(Boolean).slice(0, 3).map((point, index) => (
                                                <li key={`${index}-${point}`}>{point}</li>
                                            ))}
                                        </ul>
                                    )}
                                    {activeDayData.stayArea && <p className="muted"><strong>Stay near:</strong> {activeDayData.stayArea}</p>}
                                </div>
                                <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => regenerate(activeDayData.dayNumber)}
                                    disabled={loading || !plan.id}
                                >
                                    Regen day
                                </button>
                            </div>

                            <details className="explore-day-stops">
                                <summary>See {activeDayData.stops?.length || 0} suggested places</summary>
                                <ol className="explore-stop-list">
                                {(activeDayData.stops || []).map((stop, idx) => (
                                    <li
                                        key={stop.id || idx}
                                        className={selectedId === stop.id ? 'selected' : ''}
                                    >
                                        <button
                                            type="button"
                                            className="explore-stop-main"
                                            onClick={() => onSelectStop?.(stop)}
                                        >
                                            <span className="explore-stop-time">
                                                {stop.startTime || '—'}
                                                {stop.endTime ? `–${stop.endTime}` : ''}
                                            </span>
                                            <span className="explore-stop-body">
                                                <strong>{stop.name}</strong>
                                                {stop.address && <em>{stop.address}</em>}
                                                {stop.reason && <em className="reason">{stop.reason}</em>}
                                                <span className="explore-stop-meta">
                                                    {stop.category} · {stop.energy || 'medium'} energy
                                                </span>
                                            </span>
                                        </button>

                                        {editingStopId === stop.id && stop.id ? (
                                            <div className="explore-stop-edit">
                                                <input
                                                    value={editDraft.name}
                                                    onChange={(e) => setEditDraft({ ...editDraft, name: e.target.value })}
                                                    placeholder="Name"
                                                />
                                                <div className="explore-planner-row">
                                                    <input
                                                        value={editDraft.startTime}
                                                        onChange={(e) => setEditDraft({ ...editDraft, startTime: e.target.value })}
                                                        placeholder="Start HH:MM"
                                                    />
                                                    <input
                                                        value={editDraft.endTime}
                                                        onChange={(e) => setEditDraft({ ...editDraft, endTime: e.target.value })}
                                                        placeholder="End HH:MM"
                                                    />
                                                </div>
                                                <input
                                                    value={editDraft.notes}
                                                    onChange={(e) => setEditDraft({ ...editDraft, notes: e.target.value })}
                                                    placeholder="Notes"
                                                />
                                                <div className="explore-planner-actions">
                                                    <button type="button" className="btn btn-primary btn-sm" onClick={commitEdit} disabled={loading}>
                                                        Save stop
                                                    </button>
                                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditingStopId(null)}>
                                                        Cancel
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className="explore-stop-actions">
                                                {stop.lat == null && (
                                                    <a
                                                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${stop.name} ${stop.address || plan.destination}`)}`}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                    >
                                                        Search in Maps ↗
                                                    </a>
                                                )}
                                                {user && plan.id && <>
                                                    <button type="button" onClick={() => beginEdit(stop)}>Edit</button>
                                                    <button type="button" onClick={() => removeStop(stop.id)}>Remove</button>
                                                </>}
                                            </div>
                                        )}
                                    </li>
                                ))}
                                </ol>
                            </details>
                        </section>
                    )}
                </div>
            )}
        </div>
    );
}
