import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api from '../api/index.js';
import { useAuthStore } from '../store/authStore.js';
import { encodeState } from '../utils/splitCalculator.js';
import { copyLink, whatsappUrl } from '../utils/share.js';
import useSeo from '../hooks/useSeo.js';
import { ROUTE_SEO } from '../seo/seoConfig.js';
import { isTripPollDecisionReached } from '../utils/tripPollAnalytics.js';
import './TripPoll.css';

const path = 'tools/trip-pakki-hai';
const endpoint = '/trips/polls';
const money = (n) => '₹' + n.toLocaleString('en-IN');
const day = (d) =>
    new Date(d).toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Kolkata',
    });
function track(event, eventCallback) {
    if (
        navigator.globalPrivacyControl ||
        navigator.doNotTrack === '1' ||
        window.doNotTrack === '1' ||
        typeof window.gtag !== 'function'
    ) {
        return false;
    }
    // Never attach the invitation fragment, voter names or budget to analytics.
    window.gtag('event', 'trip_poll_' + event, {
        send_to: 'G-R5LE1NDMJW',
        page_location: window.location.origin + '/' + path + '/',
        page_referrer: '',
        ...(eventCallback ? { event_callback: eventCallback, event_timeout: 1000 } : {}),
    });
    return true;
}
function calendarLink(deadline, link) {
    const end = Date.parse(deadline);
    const start = end - Math.min(86400000, Math.floor((end - Date.now()) / 2));
    const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    return (
        'https://calendar.google.com/calendar/render?' +
        new URLSearchParams({
            action: 'TEMPLATE',
            text: 'Confirm your group trip vote',
            details: link,
            dates: stamp(start) + '/' + stamp(Math.min(end, start + 900000)),
        })
    );
}
function browserKey(id) {
    const key = 'pns.poll.' + id;
    const secret =
        localStorage.getItem(key) ||
        Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, secret);
    return secret;
}

export default function TripPoll() {
    const { hash, state } = useLocation();
    useSeo({ ...ROUTE_SEO[path], path });
    return (
        <div className="pakki">
            <Planner key={hash} id={hash.slice(1)} createdHere={state?.createdHere} />
        </div>
    );
}

function Planner({ id, createdHere }) {
    const navigate = useNavigate();
    const user = useAuthStore((s) => s.user);
    const [poll, setPoll] = useState(null);
    const [dates, setDates] = useState(['']);
    const [choice, setChoice] = useState('Yes');
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const [error, setError] = useState('');
    const [drop, setDrop] = useState(1);
    const decisionReachedTracked = useRef(false);
    const link = window.location.origin + '/' + path + '/#' + id;
    const [expired, setExpired] = useState(false);
    const closed = expired || (poll && Date.parse(poll.deadline) <= Date.now());
    useEffect(() => {
        if (!poll || closed) return;
        const timer = setInterval(() => {
            if (Date.parse(poll.deadline) <= Date.now()) setExpired(true);
        }, 10000);
        return () => clearInterval(timer);
    }, [poll, closed]);

    useEffect(() => {
        if (closed || decisionReachedTracked.current || !isTripPollDecisionReached(poll)) return;
        decisionReachedTracked.current = true;
        track('decision_reached');
    }, [poll, closed]);

    async function request(action) {
        setBusy(true);
        setNotice('');
        setError('');
        try {
            await action();
        } catch (e) {
            setError(
                e.response?.data?.message ||
                    'Could not save or load the poll. Check your connection and browser storage, then retry.',
            );
        } finally {
            setBusy(false);
        }
    }
    async function load(vote) {
        const { data } = await api.post(endpoint + '/' + id, { secret: browserKey(id), vote });
        if (!poll) setChoice(data.mine?.choice || 'Yes');
        setPoll(data);
        setDrop(1);
    }
    useEffect(() => {
        if (!id) {
            track('open');
            return;
        }
        request(async () => {
            await load();
            if (!createdHere) track('invite_open');
        });
    }, [id, createdHere]);

    function submit(e) {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        request(async () => {
            if (!id) {
                const { data } = await api.post(endpoint, {
                    title: form.get('title'),
                    dates,
                    deadline: form.get('deadline') + ':00+05:30',
                    fixed: Number(form.get('fixed')),
                    individual: Number(form.get('individual')),
                    target: Number(form.get('target')),
                    ceiling: Number(form.get('ceiling')),
                });
                track('created');
                navigate('/' + path + '/#' + data.id, { state: { createdHere: true } });
            } else {
                await load({
                    name: form.get('name'),
                    choice,
                    dates: form.getAll('available'),
                    budget: Number(form.get('budget')),
                    remind: form.has('remind'),
                });
                setNotice('Vote saved. Return in this browser to edit it.');
                track(poll.mine ? 'updated' : choice === 'Yes' ? 'confirmed' : 'voted');
            }
        });
    }

    const number = (name, title, min = 0, max = 10000000, value) => (
        <label>
            {title}
            <input
                name={name}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                required
                defaultValue={value}
            />
        </label>
    );
    const remaining = (poll?.count || 0) - drop;
    return (
        <>
            <header>
                <strong>PICKANDSYNC / GROUP PLANNER</strong>
                <h1>{poll?.title || 'Trip Pakki Hai?'}</h1>
                <p>
                    {poll
                        ? 'Voting ' +
                          (closed ? 'closed' : 'closes') +
                          ' · ' +
                          new Date(poll.deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
                          ' IST'
                        : 'Find a date, agree on a budget and see what happens if friends cancel. No account needed.'}
                </p>
            </header>
            {!id && (
                <form onSubmit={submit}>
                    <h2>Plan with friends</h2>
                    <small>
                        Pick up to eight departure dates. Everyone votes using one shared link. You can vote too.
                    </small>
                    <label>
                        Trip name
                        <input name="title" placeholder="Manali weekend" maxLength={80} required />
                    </label>
                    <div className="pk-grid">
                        {number('target', 'Group size including you', 2, 30, 6)}
                        {number('ceiling', 'Target cost per person (₹)', 1)}
                        {number('fixed', 'Shared costs for the group (₹)')}
                        {number('individual', 'Extra cost per person (₹)', 0, 10000000, 0)}
                    </div>
                    <small>
                        Example: enter the entire villa price under shared costs and each person’s ticket under
                        extra cost.
                    </small>
                    <label>
                        Vote by (India time)
                        <input name="deadline" type="datetime-local" required />
                    </label>
                    <h3>Possible departure dates</h3>
                    {dates.map((date, i) => (
                        <div className="pk-row" key={i}>
                            <input
                                aria-label={'Date ' + (i + 1)}
                                type="date"
                                value={date}
                                required
                                onChange={(e) => setDates(dates.map((d, j) => (i === j ? e.target.value : d)))}
                            />
                            {dates.length > 1 && (
                                <button
                                    type="button"
                                    className="secondary"
                                    onClick={() => setDates(dates.filter((_, j) => i !== j))}
                                >
                                    Remove
                                </button>
                            )}
                        </div>
                    ))}
                    {dates.length < 8 && (
                        <button className="secondary" type="button" onClick={() => setDates([...dates, ''])}>
                            + Add another date
                        </button>
                    )}
                    <small>
                        Anyone with the link can vote and see confirmed names. Use nicknames. Polls expire 30 days
                        after voting closes.
                    </small>
                    <button disabled={busy}>Create free poll</button>
                </form>
            )}
            {poll && (
                <div className="pk-columns">
                    <section>
                        <h2>{poll.count || poll.maybe ? day(poll.date) : 'Waiting for votes'}</h2>
                        <strong>
                            {poll.ready}% of target confirmed · {poll.count}/{poll.target}
                        </strong>
                        <progress aria-label="Target group confirmed" max="100" value={poll.ready} />
                        <p>
                            {poll.replies} {poll.replies === 1 ? 'reply' : 'replies'} · {poll.maybe} maybe on the
                            leading date
                        </p>
                        {poll.options.map((o) => (
                            <div key={o.date} className="pk-row">
                                <b>{day(o.date)}</b>
                                <span>
                                    {o.count} yes · {o.maybe} maybe
                                </span>
                            </div>
                        ))}
                        <small>
                            The date with the most confirmations wins. Ties use maybe votes, then the earliest
                            date.
                        </small>
                        <h2>{poll.price !== null ? money(poll.price) + ' each' : 'Cost estimate'}</h2>
                        <p>
                            {money(poll.fixed)} shared + {money(poll.individual)} each. Target{' '}
                            {money(poll.ceiling)} each.
                        </p>
                        <b>
                            {poll.minimum && poll.minimum <= 30
                                ? 'Minimum to meet target: ' + poll.minimum
                                : 'Target unreachable within 30 seats. Review costs.'}
                        </b>
                        <p>
                            {poll.fits === null
                                ? 'Budget fit appears after 3 confirmations.'
                                : poll.fits + ' of ' + poll.count + ' confirmed budgets cover this cost.'}
                        </p>
                        {poll.count > 0 && <p>Confirmed: {poll.members.join(', ')}</p>}
                        {poll.count > 1 && (
                            <>
                                <label>
                                    What if {drop} {drop === 1 ? 'person cancels' : 'people cancel'}?
                                    <input
                                        type="range"
                                        min="1"
                                        max={poll.count - 1}
                                        value={drop}
                                        onChange={(e) => setDrop(+e.target.value)}
                                    />
                                </label>
                                <output>
                                    {remaining} left · {money(Math.ceil(poll.fixed / remaining) + poll.individual)}{' '}
                                    each if shared costs stay fixed.
                                </output>

                                <a
                                    className="secondary"
                                    onClick={(e) => {
                                        e.preventDefault();
                                        const href = e.currentTarget.getAttribute('href');
                                        let opened = false;
                                        const open = () => {
                                            if (opened) return;
                                            opened = true;
                                            navigate(href);
                                        };
                                        if (track('split', open)) window.setTimeout(open, 1000);
                                        else open();
                                    }}
                                    href={
                                        '/tools/trip-cost-splitter/?poll=' +
                                        id +
                                        '#' +
                                        encodeState(
                                            poll.members.map((name, i) => ({ name, id: String(i) })),
                                            [],
                                        )
                                    }
                                >
                                    Open splitter with confirmed friends
                                </a>
                                <small>
                                    Each poll has its own split. Reopening restores your saved group and expenses.
                                </small>
                            </>
                        )}
                        <button className="secondary" disabled={busy} onClick={() => request(() => load())}>
                            Refresh results
                        </button>
                    </section>
                    <section>
                        {!closed && (
                            <>
                                <a
                                    className="whatsapp"
                                    href={whatsappUrl('Vote on our trip dates and budget: ' + link)}
                                    target="_blank"
                                    rel="noreferrer"
                                    onClick={() => track('whatsapp')}
                                >
                                    Invite on WhatsApp
                                </a>
                                <button
                                    className="secondary"
                                    onClick={() => {
                                        copyLink(link);
                                        track('copy');
                                    }}
                                >
                                    Copy invite link
                                </button>
                                <a
                                    className="secondary"
                                    target="_blank"
                                    rel="noreferrer"
                                    href={calendarLink(poll.deadline, link)}
                                >
                                    Add a Google Calendar reminder
                                </a>
                                <form onSubmit={submit}>
                                    <h2>Your vote</h2>
                                    <label>
                                        Nickname
                                        <input
                                            name="name"
                                            required
                                            maxLength={32}
                                            defaultValue={poll.mine?.name}
                                        />
                                    </label>
                                    <label>
                                        Can you come?
                                        <select value={choice} onChange={(e) => setChoice(e.target.value)}>
                                            <option>Yes</option>
                                            <option>Maybe</option>
                                            <option>No</option>
                                        </select>
                                    </label>
                                    {choice !== 'No' && (
                                        <>
                                            <b>Select all dates that work</b>
                                            {poll.dates.map((d) => (
                                                <label className="pk-check" key={d}>
                                                    <input
                                                        type="checkbox"
                                                        name="available"
                                                        value={d}
                                                        defaultChecked={poll.mine?.dates.includes(d)}
                                                    />
                                                    {day(d)}
                                                </label>
                                            ))}
                                            {number(
                                                'budget',
                                                'Your private maximum (₹)',
                                                1,
                                                10000000,
                                                poll.mine?.budget || '',
                                            )}
                                        </>
                                    )}
                                    {choice === 'Maybe' &&
                                        (user?.email ? (
                                            <label className="pk-check">
                                                <input
                                                    type="checkbox"
                                                    name="remind"
                                                    defaultChecked={poll.mine?.remind}
                                                />
                                                Email me during the last 24 hours
                                            </label>
                                        ) : (
                                            <small>
                                                Sign in for an optional email reminder. Guest votes work without
                                                it.
                                            </small>
                                        ))}
                                    <small>
                                        Confirmed nicknames are visible to anyone with the link. Edit your vote on
                                        this browser only.
                                    </small>
                                    <button disabled={busy}>{poll.mine ? 'Update vote' : 'Save vote'}</button>
                                </form>
                            </>
                        )}
                        <a className="secondary" href={'/' + path + '/'}>
                            Start another poll
                        </a>
                    </section>
                </div>
            )}
            {busy && <p role="status">Updating…</p>}
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            {id && !poll && !busy && <button onClick={() => request(() => load())}>Retry loading</button>}
        </>
    );
}
