import { useState } from 'react';
import toast from 'react-hot-toast';
import { Link } from 'react-router-dom';
import { waitlistApi } from '../api/index.js';
import './WaitlistPage.css';

const INTERESTS = [
    ['group-trips', 'Group trips'], ['solo-travel', 'Solo travel'], ['food', 'Food and cafes'],
    ['nature', 'Nature'], ['culture', 'Culture'], ['adventure', 'Adventure'], ['weekend-getaways', 'Weekend getaways'],
];

export default function WaitlistPage() {
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const [form, setForm] = useState({ email: '', city: '', interests: [], inviteSource: '', consent: false, company: '' });
    const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
    const submit = async (event) => {
        event.preventDefault();
        if (form.company) return; // Honeypot for basic bot submissions.
        setBusy(true);
        try {
            const { data } = await waitlistApi.join(form);
            setDone(true);
            toast.success(data.message);
        } catch (error) {
            toast.error(error.response?.data?.message || 'Could not join the list. Please try again.');
        } finally { setBusy(false); }
    };

    return <main className="waitlist-page page-atmosphere">
        <section className="waitlist-card">
            <p className="waitlist-kicker">PickAndSync, together</p>
            <h1>Make your next group trip easier.</h1>
            <p>Get occasional product updates and early access to travel tools built for planning together.</p>
            {done ? <div role="status" className="waitlist-success"><strong>You’re on the list.</strong><span>Thanks for helping shape better group trips.</span></div> : <form onSubmit={submit}>
                <label>Email<input type="email" autoComplete="email" maxLength="254" required value={form.email} onChange={(e) => update('email', e.target.value)} /></label>
                <label>Home city<input type="text" autoComplete="address-level2" minLength="2" maxLength="100" required value={form.city} onChange={(e) => update('city', e.target.value)} /></label>
                <fieldset><legend>What kind of travel do you like?</legend>{INTERESTS.map(([value, label]) => <label className="waitlist-check" key={value}><input type="checkbox" checked={form.interests.includes(value)} onChange={(e) => update('interests', e.target.checked ? [...form.interests, value] : form.interests.filter((item) => item !== value))} />{label}</label>)}</fieldset>
                <label>Where did you hear about us?<select required value={form.inviteSource} onChange={(e) => update('inviteSource', e.target.value)}><option value="">Choose one</option>{[['friend','Friend'],['instagram','Instagram'],['linkedin','LinkedIn'],['whatsapp','WhatsApp'],['google','Google search'],['other','Other']].map(([v,l]) => <option value={v} key={v}>{l}</option>)}</select></label>
                <label className="waitlist-check"><input type="checkbox" required checked={form.consent} onChange={(e) => update('consent', e.target.checked)} />I agree to receive occasional PickAndSync product updates by email.</label>
                <label className="waitlist-trap" aria-hidden="true">Company<input tabIndex="-1" autoComplete="off" value={form.company} onChange={(e) => update('company', e.target.value)} /></label>
                <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Joining…' : 'Join the waitlist'}</button>
                <small>Read our <Link to="/privacy-policy">Privacy Policy</Link>.</small>
            </form>}
        </section>
    </main>;
}
