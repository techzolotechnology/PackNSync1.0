import { randomUUID } from 'node:crypto';
import { AppError } from './AppError.js';
import { GROWTH_CAMPAIGN_EVENTS, GROWTH_CAMPAIGN_SOURCES, GROWTH_CAMPAIGN_TARGETS, isCampaignKey } from '../../../shared/websiteGrowth.mjs';

export const EMPTY_WORKSPACE = () => ({ imports: [], campaignImports: [], signals: [], drafts: [] });
export const BASELINE = { clicks: 28, period: 'About two months', source: 'Founder reported Dec 27, 2026; not an imported measurement' };
const fail = (message, status = 400) => { throw new AppError(message, status); };
const plain = (v, max, label, required = true) => {
    if (typeof v !== 'string') fail(label + ' must be text.');
    const x = v.trim();
    if ((required && !x) || x.length > max || /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u.test(x)) fail('Invalid ' + label + '.');
    if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(x) || /(?:\+?91[ .-]?)?\b[6-9](?:[ .-]?\d){9}\b/.test(x)) fail('Remove personal contact details from ' + label + '.');
    return x;
};
function dateOnly(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) fail('Use YYYY-MM-DD dates.');
    const d = new Date(v + 'T00:00:00Z');
    if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10) !== v) fail('Invalid date.');
    return v;
}
function integer(v, label) {
    const x = String(v).trim();
    if (!/^\d{1,10}$/.test(x)) fail('Invalid ' + label + '.');
    const n = Number(x);
    if (!Number.isSafeInteger(n) || n > 1e9) fail('Invalid ' + label + '.');
    return n;
}
export function parseCsv(text) {
    if (typeof text !== 'string' || text.length > 180000) fail('CSV must be under 180,000 characters.');
    const rows = []; let row = [], field = '', quoted = false, closed = false;
    const pushField = () => { if (field.length > 3000) fail('CSV field too long.'); row.push(field); field = ''; closed = false; };
    const pushRow = () => { pushField(); if (row.some(x => x.trim())) rows.push(row); row = []; if(rows.length > 501) fail('Use at most 500 data rows.'); };
    for (let i=0;i<text.length;i++) {
        const c = text[i]; if (i === 0 && c === '\uFEFF') continue;
        if (quoted) { if (c === '"' && text[i+1] === '"') { field += '"'; i++; } else if(c === '"') {quoted=false; closed=true;} else field+=c; continue; }
        if (c === '"' && !field && !closed) { quoted = true; continue; }
        if(c === ',') { pushField(); continue; }
        if(c === '\n' || c === '\r') { if(c === '\r' && text[i+1] === '\n') i++; pushRow(); continue; }
        if (closed || c === '"') fail('Malformed CSV quoting.');
        field += c;
    }
    if (quoted) fail('CSV contains an unclosed quote.');
    if (field || row.length || closed) pushRow();
    return rows;
}
export function parseSearchImport(csv, start, end, country = 'All countries') {
    start = dateOnly(start); end = dateOnly(end);
    if (start > end || (new Date(end)-new Date(start))/86400000 > 366 || end > new Date().toISOString().slice(0,10)) fail('Invalid reporting window.');
    country = plain(country, 60, 'country/filter');
    const rows = parseCsv(csv);
    if (rows.length < 2) fail('Search Console CSV requires a header and queries.');
    const headers = rows[0].map(x => x.trim().toLowerCase());
    const q = headers.findIndex(x => ['query','queries','top queries'].includes(x));
    const c = headers.indexOf('clicks'), m = headers.indexOf('impressions');
    if (q < 0 || c < 0 || m < 0 || new Set(headers).size !== headers.length) fail('CSV must include unique Query, Clicks and Impressions headers.');
    const seen = new Set();
    const result = rows.slice(1).map(row => {
        if (row.length !== headers.length) fail('CSV column count mismatch.');
        const query = plain(row[q], 200, 'search query');
        const key = query.toLowerCase(); if(seen.has(key)) fail('Duplicate query in the same import.'); seen.add(key);
        const clicks = integer(row[c], 'clicks'), impressions = integer(row[m], 'impressions');
        if(clicks > impressions) fail('Clicks cannot exceed impressions.');
        return {query, clicks, impressions};
    });
    return {id: randomUUID(), start, end, country, importedAt: new Date().toISOString(), rows: result};
}
export function parseCampaignImport(csv, start, end, source) {
    start=dateOnly(start); end=dateOnly(end);
    if(start>end || (new Date(end)-new Date(start))/86400000>366 || end>new Date().toISOString().slice(0,10)) fail('Invalid reporting window.');
    source=plain(source,100,'analytics source');
    const rows=parseCsv(csv);
    if(rows.length<2) fail('Campaign CSV requires data rows.');
    const headers=rows[0].map(x=>x.trim().toLowerCase());
    const idx=['campaign','sessions','signups','activated users'].map(k=>headers.indexOf(k));
    if(idx.some(i=>i<0) || new Set(headers).size!==headers.length) fail('Required headers: Campaign, Sessions, Signups, Activated users.');
    const seen=new Set();
    const result=rows.slice(1).map(row=>{
        if(row.length!==headers.length)fail('CSV column count mismatch.');
        const campaign=plain(row[idx[0]],60,'campaign');
        if(!isCampaignKey(campaign)||seen.has(campaign))fail('Use unique lowercase campaign identifiers.');
        seen.add(campaign);
        return {campaign,sessions:integer(row[idx[1]],'sessions'),signups:integer(row[idx[2]],'signups'),activated:integer(row[idx[3]],'activated users')};
    });
    return {id:randomUUID(),start,end,source,importedAt:new Date().toISOString(),rows:result};
}
export function rankQueries(rows) {
    return rows.filter(r=>r.impressions>0).map(r => ({...r, ctr: r.clicks/r.impressions, priority: Math.round(Math.sqrt(r.impressions)*(1-r.clicks/r.impressions)*100)/100}))
        .sort((a,b)=>b.priority-a.priority || b.impressions-a.impressions).slice(0,30);
}
const CHANNELS = GROWTH_CAMPAIGN_SOURCES;
const TARGETS = GROWTH_CAMPAIGN_TARGETS;
export function normalizeDraft(input) {
    if(!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid draft.');
    const title=plain(input.title,120,'draft title'), copy=plain(input.copy,2000,'draft copy');
    const channel=plain(input.channel,20,'channel'); if(!CHANNELS.includes(channel)) fail('Unknown channel.');
    if(!TARGETS.includes(input.target)) fail('Select an approved PickAndSync landing page.');
    const campaign=plain(input.campaign,60,'campaign'); if(!isCampaignKey(campaign)) fail('Use a lowercase campaign identifier.');
    const source=channel.toLowerCase();
    const url = new URL(input.target, 'https://pickandsync.com');
    url.search = new URLSearchParams({utm_source:source,utm_medium:'organic',utm_campaign:campaign}).toString();
    return {id:randomUUID(), title, copy, channel, target:input.target, campaign, url:url.href, status:'draft', createdAt:new Date().toISOString(), reviewedAt:null};
}
export function normalizeSignal(input) {
    if(!input || typeof input !== 'object' || Array.isArray(input)) fail('Invalid research signal.');
    const title=plain(input.title,140,'research title'), note=plain(input.note,500,'research note');
    let url; try {url=new URL(input.url);} catch {fail('Invalid evidence URL.');}
    if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash || !url.hostname.includes('.') || url.href.length>500 || /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) fail('Use a public HTTPS evidence URL without query or fragment.');
    return {id:randomUUID(),title,note,url:url.href,createdAt:new Date().toISOString()};
}
export function generateDrafts(workspace) {
    const recent=workspace.imports.at(-1);
    const top=recent ? rankQueries(recent.rows).slice(0,3) : [];
    const suggestions = [
        {title:'Start a weekend group trip',channel:'Community',target:'/trips/create/',campaign:'weekend-trip-planners',copy:'Planning a trip with friends? Start a group trip, agree on the details and share it with your group. Create your plan on PickAndSync.'},
        {title:'Split the travel budget',channel:'SEO',target:'/tools/trip-cost-splitter/',campaign:'group-trip-cost-splitter',copy:'How much will a trip cost per person? Try the group trip cost splitter, then create a plan with friends.'},
        {title:'Group trip planning checklist',channel:'SEO',target:'/guides/group-trip-planning-checklist-india/',campaign:'group-trip-planning-checklist',copy:'Planning a weekend with friends? Start with a shared checklist: agree on dates, budget, transport and responsibilities before booking. Read the checklist, then create your group trip.'},
        {title:'Invite your travel group',channel:'Referral',target:'/trips/create/',campaign:'invite-your-travel-group',copy:'Bring your own travel group together. Create a trip, choose invite-only if you prefer and share your invitation privately.'},
        ...top.map((q,i)=>({title:'Search opportunity '+(i+1)+': '+q.query.slice(0,85),channel:'SEO',target:'/trips/',campaign:'search-'+recent.end+'-'+(i+1),copy:'Draft a useful group-travel guide that answers this search intent: '+q.query+'. Use verified travel information and an honest trip-planning call to action; review before publication.'}))
    ];
    const existing=new Set(workspace.drafts.map(d=>d.campaign));
    return suggestions.filter(d=>!existing.has(d.campaign)).map(normalizeDraft);
}
export function applyGrowthChange(workspace, change) {
    if(!change || typeof change !== 'object' || Array.isArray(change)) fail('Invalid action.');
    const next=structuredClone(workspace);
    next.campaignImports ??= [];
    switch(change.action) {
        case 'import-search': {
            const x=parseSearchImport(change.csv,change.start,change.end,change.country || 'All countries');
            if(next.imports.some(i=>i.start===x.start && i.end===x.end && i.country===x.country)) fail('This reporting window and filter is already imported.',409);
            if(next.imports.length>=24) fail('Import workspace limit reached.',409);
            next.imports.push(x); break;
        }
        case 'import-campaigns': {
            const x=parseCampaignImport(change.csv,change.start,change.end,change.source);
            if(next.campaignImports.some(i=>i.start===x.start&&i.end===x.end&&i.source===x.source))fail('This campaign reporting window and source are already imported.',409);
            if(next.campaignImports.length>=24)fail('Campaign reporting workspace limit reached.',409);
            next.campaignImports.push(x);break;
        }
        case 'add-signal': if(next.signals.length>=100) fail('Research workspace limit reached.',409); next.signals.push(normalizeSignal(change.signal)); break;
        case 'add-draft': if(next.drafts.length>=200) fail('Draft workspace limit reached.',409); next.drafts.push(normalizeDraft(change.draft)); break;
        case 'import-drafts': {
            if(!Array.isArray(change.drafts) || change.drafts.length<1 || change.drafts.length>20 || next.drafts.length+change.drafts.length>200) fail('Import between 1 and 20 drafts.');
            next.drafts.push(...change.drafts.map(normalizeDraft)); break;
        }
        case 'generate': {
            const generated=generateDrafts(next); if(next.drafts.length+generated.length>200) fail('Draft workspace limit reached.',409); next.drafts.push(...generated); break;
        }
        case 'review': {
            const draft=next.drafts.find(d=>d.id===change.id);
            if(!draft || draft.status!=='draft' || !['approved','rejected'].includes(change.decision)) fail('Only pending drafts can be approved or rejected.',409);
            draft.status=change.decision; draft.reviewedAt=new Date().toISOString(); break;
        }
        default: fail('Unknown growth action.');
    }
    if(JSON.stringify(next).length>1500000) fail('Growth workspace storage limit reached.',409);
    return next;
}
// The SQL report is built from anonymous aggregate actions, never user identities.
export function summarizeCampaignActions(rows) {
    const campaigns = new Map();
    for (const row of rows) {
        if (!isCampaignKey(row.campaign) || !GROWTH_CAMPAIGN_SOURCES.includes(row.source)
            || !GROWTH_CAMPAIGN_EVENTS.includes(row.event) || !Number.isSafeInteger(row.count) || row.count < 0) continue;
        const key = row.source + '|' + row.campaign;
        if (!campaigns.has(key)) campaigns.set(key, { campaign: row.campaign, source: row.source, actions: {} });
        const actions = campaigns.get(key).actions;
        actions[row.event] = (actions[row.event] || 0) + row.count;
    }
    return [...campaigns.values()].sort((a,b) =>
        ((b.actions.trip_created||0)+(b.actions.trip_join_completed||0))-((a.actions.trip_created||0)+(a.actions.trip_join_completed||0))
        || (b.actions.landing||0)-(a.actions.landing||0) || a.campaign.localeCompare(b.campaign));
}
export function summarizeGrowth(workspace) {
    const current=workspace.imports.at(-1);
    const campaignReport=workspace.campaignImports?.at(-1)??null;
    const search=current ? {start:current.start,end:current.end,country:current.country,clicks:current.rows.reduce((n,r)=>n+r.clicks,0),impressions:current.rows.reduce((n,r)=>n+r.impressions,0),opportunities:rankQueries(current.rows),rows:current.rows.length} : null;
    return {baseline:BASELINE,search,campaignReport,campaignImportCount:workspace.campaignImports?.length??0,imports:workspace.imports.map(({id,start,end,country,importedAt})=>({id,start,end,country,importedAt})),signals:workspace.signals,drafts:workspace.drafts,approved:workspace.drafts.filter(d=>d.status==='approved')};
}
