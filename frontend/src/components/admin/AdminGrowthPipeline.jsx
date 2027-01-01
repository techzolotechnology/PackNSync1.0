import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../api/index.js';
import { GROWTH_CAMPAIGN_SOURCES, GROWTH_CAMPAIGN_TARGETS } from '../../../../shared/websiteGrowth.mjs';
import './AdminGrowthPipeline.css';
import AdminNewYearSignupPromo from './AdminNewYearSignupPromo.jsx';

const initialDraft={title:'',copy:'',channel:'Community',target:'/trips/create/',campaign:''};
const emptySignal={title:'',url:'',note:''};
const errText=(e)=>e?.response?.data?.message || 'Could not complete the growth request.';
const fmt=(n)=>typeof n==='number'?n.toLocaleString('en-IN'):'Not connected';
export default function AdminGrowthPipeline(){
    const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
    const [csv,setCsv]=useState(''),[start,setStart]=useState(''),[end,setEnd]=useState(''),[country,setCountry]=useState('India');
    const [campaignCsv,setCampaignCsv]=useState(''),[campaignStart,setCampaignStart]=useState(''),[campaignEnd,setCampaignEnd]=useState(''),[campaignSource,setCampaignSource]=useState('GA4 verified aggregate');
    const [draft,setDraft]=useState(initialDraft),[signal,setSignal]=useState(emptySignal),[importJson,setImportJson]=useState('');
    const load=useCallback(async()=>{
        setBusy(true); setError('');
        try{setData((await adminApi.getGrowthPipeline()).data.data);}
        catch(e){setData(null);setError(errText(e));}
        finally{setBusy(false);}
    },[]);
    useEffect(()=>{load();},[load]);
    const change=async(payload)=>{
        if(!data||busy)return false;
        setBusy(true);setError('');setNotice('');
        try{
            const result=(await adminApi.changeGrowthPipeline({version:data.version,...payload})).data.data;
            setData(prev=>({...prev,...result}));setNotice('Saved. Nothing has been published.');return true;
        }catch(e){setError(errText(e));return false;}
        finally{setBusy(false);}
    };
    function download(name,payload){
        const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
        const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    const readCsv=async(e)=>{
        const file=e.target.files?.[0]; if(!file)return;
        if(file.size>180000){setError('Choose a CSV under 180 KB.');return;}
        try{setCsv(await file.text());setError('');}catch{setError('Could not read CSV.');}
    };
    const pending=data?.drafts?.filter(d=>d.status==='draft')||[];
    const approved=data?.approved||[];
    return <div className="growth-workbench">
        <div className="growth-title"><div><small>PICKANDSYNC / ACQUISITION</small><h2>Growth workspace</h2><p>Actual group-trip users, not installs. Research, prepare and review marketing; publishing remains manual.</p></div><button type="button" disabled={busy} onClick={load}>Refresh</button></div>
        {error&&<p role="alert" className="growth-error">{error}</p>}{notice&&<p role="status" className="growth-notice">{notice}</p>}
        <AdminNewYearSignupPromo/>
        {!data?<p>{busy?'Loading growth workspace…':'Workspace unavailable. Verify migration and refresh.'}</p>:<>
            <div className="growth-metrics">
                <article><small>Activated people · last 30 days</small><strong>{fmt(data.activation?.distinct)}</strong><span>Goal: 100 distinct users</span></article>
                <article><small>Trip organisers</small><strong>{fmt(data.activation?.creators)}</strong><span>Non-draft trips</span></article>
                <article><small>Approved members</small><strong>{fmt(data.activation?.members)}</strong><span>Non-organisers · record age</span></article>
                <article><small>Search clicks</small><strong>{fmt(data.search?.clicks)}</strong><span>{data.search?data.search.start+' to '+data.search.end:'28 founder-reported; import CSV to verify'}</span></article>
            </div>
            <p className="growth-muted">{data.activation?.definition} Search metrics are aggregate query rows only, not guaranteed full property totals. Baseline: {data.baseline.clicks} clicks, {data.baseline.period} ({data.baseline.source}).</p>
            <section className="growth-panel">
                <h3>1. Import Search Console queries</h3><p>Export Queries as CSV (Query or Top queries, Clicks, Impressions). Use matching dates and country filter; omit private contact data.</p>
                <form onSubmit={async e=>{e.preventDefault();if(await change({action:'import-search',csv,start,end,country}))setCsv('');}}>
                    <div className="growth-fields"><label>Start date<input required type="date" value={start} onChange={e=>setStart(e.target.value)}/></label><label>End date<input required type="date" value={end} onChange={e=>setEnd(e.target.value)}/></label><label>Country/filter<input required value={country} onChange={e=>setCountry(e.target.value)} maxLength={60}/></label><label>CSV file<input type="file" accept=".csv,text/csv" onChange={readCsv}/></label></div>
                    <label>CSV text<textarea required value={csv} onChange={e=>setCsv(e.target.value)} maxLength={180000} rows={4} placeholder="Top queries,Clicks,Impressions"/></label>
                    <button disabled={busy}>Import aggregate data</button>
                </form>
                {data.search&&<><h4>Priority opportunities · {data.search.country}</h4><div className="growth-table"><table><thead><tr><th>Query</th><th>Clicks</th><th>Impressions</th><th>CTR</th></tr></thead><tbody>{data.search.opportunities.map(r=><tr key={r.query}><td>{r.query}</td><td>{r.clicks}</td><td>{r.impressions}</td><td>{(r.ctr*100).toFixed(1)}%</td></tr>)}</tbody></table></div></>}
                <p className="growth-muted">{data.imports.length} reporting windows imported.</p>
            </section>
            <section className="growth-panel"><h3>2. Research signals</h3><p>Save verified public sources and observations. No automatic browsing or outreach.</p>
                <form onSubmit={async e=>{e.preventDefault();if(await change({action:'add-signal',signal}))setSignal(emptySignal);}}>
                    <label>Title<input required value={signal.title} maxLength={140} onChange={e=>setSignal({...signal,title:e.target.value})}/></label>
                    <label>Public source URL<input required type="url" value={signal.url} maxLength={500} onChange={e=>setSignal({...signal,url:e.target.value})}/></label>
                    <label>Observation<textarea required value={signal.note} maxLength={500} onChange={e=>setSignal({...signal,note:e.target.value})}/></label>
                    <button disabled={busy}>Save signal</button>
                </form>{data.signals.slice().reverse().map(s=><article className="growth-row" key={s.id}><b>{s.title}</b><p>{s.note}</p><small>{s.url}</small></article>)}
            </section>
            <section className="growth-panel"><h3>3. Create campaign drafts</h3><p>Generate starter campaigns from rules and imported search opportunities, or add your own draft. All new drafts require review.</p>
                <div className="growth-actions"><button disabled={busy} onClick={()=>change({action:'generate'})}>Generate starter drafts</button><button onClick={()=>download('pickandsync-growth-context.json',{baseline:data.baseline,search:data.search,activation:data.activation,campaignReport:data.campaignReport,campaignActions:data.campaignActions,campaignActionsAvailable:data.campaignActionsAvailable,signals:data.signals,drafts:data.drafts.map(({id,title,channel,copy,campaign,target,status})=>({id,title,channel,copy,campaign,target,status})),instructions:'Return an array of draft objects with title, copy, channel, target, campaign. No private data; no publishing.'})}>Export operator context</button></div>
                <form onSubmit={async e=>{e.preventDefault();if(await change({action:'add-draft',draft}))setDraft(initialDraft);}}>
                    <label>Title<input required maxLength={120} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
                    <label>Draft text<textarea required maxLength={2000} value={draft.copy} onChange={e=>setDraft({...draft,copy:e.target.value})} rows={4}/></label>
                    <div className="growth-fields"><label>Channel<select value={draft.channel} onChange={e=>setDraft({...draft,channel:e.target.value})}>{GROWTH_CAMPAIGN_SOURCES.map(c=><option key={c}>{c}</option>)}</select></label><label>Landing page<select value={draft.target} onChange={e=>setDraft({...draft,target:e.target.value})}>{GROWTH_CAMPAIGN_TARGETS.map(t=><option key={t}>{t}</option>)}</select></label><label>Campaign ID<input required pattern="[a-z0-9][a-z0-9_-]{1,59}" maxLength={60} value={draft.campaign} onChange={e=>setDraft({...draft,campaign:e.target.value})}/></label></div><button disabled={busy}>Save as draft</button>
                </form>
                <form onSubmit={async e=>{e.preventDefault();try{const drafts=JSON.parse(importJson);if(await change({action:'import-drafts',drafts}))setImportJson('');}catch{setError('Provide a valid JSON array of draft objects.');}}}>
                    <label>Import operator draft JSON<textarea value={importJson} required maxLength={50000} onChange={e=>setImportJson(e.target.value)} placeholder='[{"title":"...","copy":"...","channel":"SEO","target":"/trips/","campaign":"weekend-trip"}]' rows={3}/></label><button disabled={busy}>Import as pending only</button>
                </form>
            </section>
            <section className="growth-panel"><h3>4. Campaign performance</h3>
                <h4>First-party website actions · last 30 days (IST)</h4>
                <p>Approved campaign links automatically report anonymous action counts. These are browser-reported actions, not distinct visitors, verified activations or conversion rates. A person can take multiple actions; signup counts mean successful registration OTP verification, not completed trips.</p>
                {data.campaignActionsAvailable!==true ? <p role="status">Campaign reporting is not available yet. Existing activation and external import reports are still available.</p> : data.campaignActions?.length ? <div className="growth-table"><table><thead><tr><th>Campaign / source</th><th>Landings</th><th>Planner views</th><th>Planner drafts</th><th>Signup OTP requested</th><th>Signup OTP verified</th><th>Trips created</th><th>Join requests</th><th>Joins completed</th><th>Splits completed</th><th>Share opens</th></tr></thead><tbody>{data.campaignActions.map(({campaign,source,actions})=><tr key={source+'|'+campaign}><td>{campaign}<br/><small>{source}</small></td>{['landing','planner_viewed','trip_draft_started','signup_otp_started','signup_verified','trip_created','trip_join_requested','trip_join_completed','split_completed','trip_share_opened'].map(key=><td key={key}>{fmt(actions[key]||0)}</td>)}</tr>)}</tbody></table></div> : <p>No first-party campaign actions recorded. Approve a campaign, then manually share its tagged link to begin measuring.</p>}
                <h4>Optional external analytics import</h4>
                <p>Import verified aggregate reports with the exact campaign IDs in the tagged links. Do not include user identifiers. These external counts are not automatically attributed and must not be summed with website actions or as unique people.</p>
                <form onSubmit={async e=>{e.preventDefault();if(await change({action:'import-campaigns',csv:campaignCsv,start:campaignStart,end:campaignEnd,source:campaignSource}))setCampaignCsv('');}}>
                    <div className="growth-fields"><label>Start date<input required type="date" value={campaignStart} onChange={e=>setCampaignStart(e.target.value)}/></label><label>End date<input required type="date" value={campaignEnd} onChange={e=>setCampaignEnd(e.target.value)}/></label><label>Report source<input required maxLength={100} value={campaignSource} onChange={e=>setCampaignSource(e.target.value)}/></label></div>
                    <label>Campaign CSV<textarea required maxLength={180000} value={campaignCsv} onChange={e=>setCampaignCsv(e.target.value)} rows={4} placeholder="Campaign,Sessions,Signups,Activated users"/></label><button disabled={busy}>Import campaign report</button>
                </form>{data.campaignReport?<><p>{data.campaignReport.start} to {data.campaignReport.end} · {data.campaignReport.source}</p><div className="growth-table"><table><thead><tr><th>Campaign</th><th>Sessions</th><th>Signups</th><th>Activated users</th></tr></thead><tbody>{data.campaignReport.rows.map(r=><tr key={r.campaign}><td>{r.campaign}</td><td>{r.sessions}</td><td>{r.signups}</td><td>{r.activated}</td></tr>)}</tbody></table></div></>:<p>No campaign performance imported yet.</p>}
            </section>
            <section className="growth-panel"><h3>5. Review queue · {pending.length} pending</h3><p>Approving authorises inclusion in an export only. It does not send messages, publish content or spend money.</p>
                {data.drafts.slice().reverse().map(d=><article className="growth-row" key={d.id}><div className="growth-actions"><b>{d.title}</b><span className={'growth-badge '+d.status}>{d.status}</span></div><small>{d.channel} · {d.campaign}</small><p>{d.copy}</p><small className="growth-url">{d.url}</small>{d.status==='draft'&&<div className="growth-actions"><button disabled={busy} onClick={()=>change({action:'review',id:d.id,decision:'approved'})}>Approve for export</button><button disabled={busy} onClick={()=>change({action:'review',id:d.id,decision:'rejected'})}>Reject</button></div>}</article>)}
                {data.drafts.length===0&&<p>No drafts yet.</p>}<button disabled={!approved.length} onClick={()=>download('pickandsync-approved-campaigns.json',approved)}>Export {approved.length} approved drafts</button>
            </section>
        </>}
    </div>;
}
