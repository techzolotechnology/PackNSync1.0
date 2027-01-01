import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../api/index.js';

const money = n => '₹' + Number(n).toLocaleString('en-IN');
const when = d => d ? new Date(d).toLocaleString('en-IN', {timeZone:'Asia/Kolkata'}) + ' IST' : 'Not set';

export default function AdminNewYearSignupPromo() {
    const [data,setData]=useState(null), [busy,setBusy]=useState(false), [error,setError]=useState('');
    const [confirmed,setConfirmed]=useState(false);
    const load=useCallback(async()=>{
        setBusy(true);setError('');setConfirmed(false);
        try {setData((await adminApi.getNewYearSignupPromo()).data.data);}
        catch(e) {setData(null);setError(e?.response?.data?.message || 'Signup promotion is unavailable.');}
        finally {setBusy(false);}
    },[]);
    useEffect(()=>{load()},[load]);
    async function control(action) {
        if(!data || busy || (action==='start' && (!confirmed || !data.canStart))) return;
        setBusy(true);setError('');setConfirmed(false);
        try {
            setData((await adminApi.controlNewYearSignupPromo({action,expectedVersion:data.version,
                ...(action==='start'?{acknowledgement:'ENABLE INR 5000'}:{})})).data.data);
        } catch(e) {setData(null);setError(e?.response?.data?.message || 'Could not change promotion. Refresh to verify status.');}
        finally {setBusy(false);}
    }
    return <section className="growth-panel" aria-label="New Year signup credit">
        <h3>New Year 2027 signup credit</h3>
        <p>₹100 non-withdrawable wallet promo credit for each of the first 50 eligible new email-verified accounts.
            Use it on eligible car and bike rentals only; not cash/UPI. Registration and verification must occur while the promotion is open.
            Closes January 7 at 11:59 PM IST or when 50 credits are allocated, whichever comes first. Existing accounts are excluded.</p>
        <button type="button" disabled={busy} onClick={load}>Refresh promo status</button>
        {error && <p role="alert" className="growth-error">{error}</p>}
        {!data ? <p>{busy?'Loading promotion…':'No verified promotion status.'}</p> : <>
            <div className="growth-metrics">
                <article><small>Status</small><strong>{data.open?'Live':data.active?'Closed / unavailable':'Paused / not started'}</strong></article>
                <article><small>Credits awarded</small><strong>{data.claimed} / {data.maxClaims}</strong></article>
                <article><small>Total credits issued</small><strong>{money(data.awardedInr)} / {money(data.maxTotalInr)}</strong></article>
                <article><small>Remaining slots</small><strong>{data.remainingSlots}</strong><span>{money(data.remainingSlots * data.creditInr)} potential credit</span></article>
            </div>
            <p>Earliest configured start: {when(data.startAt)} · First activated: {when(data.activatedAt)} · Last admin state change: {when(data.lastChangeAt)}</p>
            <p>Grant reconciliation: {data.reconciled?'Matches claim ledger':'Needs review'} · Unspent tracked credit: {money(data.unspentInr)}</p>
            {!data.configured && <p role="status">Server deployment prerequisites are not configured. Starting is disabled.</p>}
            {!data.active && <label><input type="checkbox" checked={confirmed} disabled={!data.canStart || busy} onChange={e=>setConfirmed(e.target.checked)}/>
                I authorize up to ₹5,000 promotional credit under the above terms.</label>}
            <div className="growth-actions">
                {data.active
                    ? <button type="button" disabled={busy} onClick={()=>control('pause')}>Pause new credits</button>
                    : <button type="button" disabled={busy || !confirmed || !data.canStart} onClick={()=>control('start')}>{data.activatedAt?'Resume promo':'Start promo'}</button>}
            </div>
            <p className="growth-muted">Pausing prevents new credit. Earned credit remains in the user's promo wallet. No social posts or external messages are sent.</p>
        </>}
    </section>;
}
