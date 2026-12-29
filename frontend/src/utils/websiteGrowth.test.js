import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../config/backend.js', () => ({ API_BASE_URL: 'http://qa.local/api' }));
let storage, sent, setUrl, initializeWebsiteGrowth, trackWebsiteEvent;
beforeEach(async () => {
    vi.resetModules();
    storage = new Map();
    sent = [];
    setUrl = (url) => { window.location = new URL(url); };
    vi.stubGlobal('window', { location:new URL('https://pickandsync.com/'), doNotTrack:'0' });
    vi.stubGlobal('document', { referrer:'' });
    vi.stubGlobal('navigator', { globalPrivacyControl:false, doNotTrack:'0' });
    vi.stubGlobal('sessionStorage', { getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k) });
    vi.stubGlobal('fetch', vi.fn((url,options)=>{
        sent.push({url,options,body:JSON.parse(options.body)}); return Promise.resolve({status:204});
    }));
    ({ initializeWebsiteGrowth, trackWebsiteEvent } = await import('./websiteGrowth.js'));
});
afterEach(()=>vi.unstubAllGlobals());

describe('website campaign entry and attribution', () => {
    it.each(['seo','community','referral','social'])('attributes generated %s links', (source)=>{
        setUrl('https://pickandsync.com/trips/create/?utm_source='+source+'&utm_campaign=weekend-trip');
        initializeWebsiteGrowth();
        expect(sent[0].body.campaign).toBe('weekend-trip');
        expect(sent[0].body.source.toLowerCase()).toBe(source);
        expect(sent[0].body.landing).toBe('Trip planner');
    });
    it('retains campaign through normal navigation and switches same source to new campaign', ()=>{
        setUrl('https://pickandsync.com/guides/group-trip-planning-checklist-india/?utm_source=seo&utm_campaign=first-guide');
        initializeWebsiteGrowth();
        setUrl('https://pickandsync.com/trips/create/');
        initializeWebsiteGrowth();
        trackWebsiteEvent('trip_created', { userId:'private', email:'ignored@example.com', event:'landing', source:'Other' });
        expect(sent[1].body).toEqual({ event:'trip_created',source:'SEO',landing:'Planning checklist',market:'',vehicle:'',campaign:'first-guide' });
        expect(sent[1].options.credentials).toBe('omit');
        expect(sent[1].options.referrerPolicy).toBe('no-referrer');
        setUrl('https://pickandsync.com/trips/create/?utm_source=seo&utm_campaign=second-guide');
        initializeWebsiteGrowth();
        expect(sent[2].body.campaign).toBe('second-guide');
    });
    it('does not store private URL values and keeps invite attribution separate', ()=>{
        setUrl('https://pickandsync.com/trips/test?invite=synthetic-private-token&utm_source=seo&utm_campaign=someone%40example.com');
        initializeWebsiteGrowth();
        expect(sent[0].body).toEqual({event:'landing',source:'Trip invite',landing:'Trip details',market:'',vehicle:''});
        expect(JSON.stringify([...storage.values()])).not.toContain('synthetic-private-token');
        expect(JSON.stringify([...storage.values()])).not.toContain('someone');
    });
    it.each([['/destinations/thailand/', 'Destinations'], ['/destinations/', 'Destinations'], ['/tools/trip-pakki-hai/', 'Trip date poll']])('classifies public entry %s without storing path details', (path, landing)=> {
        setUrl('https://pickandsync.com'+path+'?utm_source=seo&utm_campaign=weekend-trip&private=ignored');
        initializeWebsiteGrowth();
        trackWebsiteEvent('planner_viewed', { destination:'private-example', invite:'secret-example' });
        expect(sent[1].body).toEqual({event:'planner_viewed',source:'SEO',landing,market:'',vehicle:'',campaign:'weekend-trip'});
        expect(JSON.stringify([...storage.values()])).not.toContain('private-example');
        expect(JSON.stringify(sent)).not.toContain('secret-example');
    });
    it('honors privacy controls on initialization and subsequent actions', ()=>{
        setUrl('https://pickandsync.com/?utm_source=seo&utm_campaign=weekend-trip');
        navigator.globalPrivacyControl=true;
        initializeWebsiteGrowth();
        trackWebsiteEvent('trip_created');
        expect(sent).toHaveLength(0);
        expect(storage.size).toBe(0);
        navigator.globalPrivacyControl=false;
        initializeWebsiteGrowth();
        navigator.doNotTrack='1';
        trackWebsiteEvent('trip_created');
        expect(sent).toHaveLength(1);
        expect(storage.size).toBe(0);
    });
});
