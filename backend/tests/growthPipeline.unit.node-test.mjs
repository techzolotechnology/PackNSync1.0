import test from 'node:test';
import assert from 'node:assert/strict';
import {EMPTY_WORKSPACE,parseCsv,parseSearchImport,rankQueries,applyGrowthChange,summarizeGrowth,normalizeDraft,normalizeSignal,summarizeCampaignActions} from '../src/utils/growthPipeline.js';
const csv='Top queries,Clicks,Impressions\n"group trips, india",2,110\nweekend trips,0,100';
const importChange={action:'import-search',csv,start:'2026-11-01',end:'2026-11-30',country:'India'};
const draft={title:'Weekend trip',copy:'Travel with friends.',channel:'Community',target:'/trips/create/',campaign:'weekend-trip',status:'approved'};
test('parse quoted comma, escape and newlines',()=>{assert.deepEqual(parseCsv('x,y\r\n"a,b","c""d"'),[['x','y'],['a,b','c"d']]);assert.throws(()=>parseCsv('x\n"bad'));});
test('import validates dates, headers, counts and duplicates',()=>{const d=parseSearchImport(csv,'2026-11-01','2026-11-30','India');assert.equal(d.rows.length,2);assert.throws(()=>parseSearchImport(csv,'2026-11-31','2026-11-30','India'));assert.throws(()=>parseSearchImport('Query,Clicks,Impressions\nx,3,1','2026-11-01','2026-11-30','India'));assert.throws(()=>parseSearchImport('Query,Clicks,Impressions\nx,0,2\nX,0,3','2026-11-01','2026-11-30','India'));});
test('baseline stays separate from unknown and imported results',()=>{assert.equal(summarizeGrowth(EMPTY_WORKSPACE()).search,null);assert.equal(summarizeGrowth(EMPTY_WORKSPACE()).baseline.clicks,28);const x=applyGrowthChange(EMPTY_WORKSPACE(),importChange);assert.equal(summarizeGrowth(x).search.clicks,2);assert.throws(()=>applyGrowthChange(x,importChange));});
test('rank search opportunities',()=>{assert.equal(rankQueries([{query:'one',clicks:2,impressions:2},{query:'two',clicks:1,impressions:90}])[0].query,'two');});
test('force every imported draft pending, enforce target and build tags',()=>{const d=normalizeDraft(draft);assert.equal(d.status,'draft');assert.equal(new URL(d.url).hostname,'pickandsync.com');assert.match(d.url,/utm_campaign=weekend-trip/);assert.throws(()=>normalizeDraft({...draft,target:'https://evil.example/'}));assert.throws(()=>normalizeDraft({...draft,campaign:'X\nY'}));});
test('draft approval and reject are terminal and only approved exported',()=>{let w=applyGrowthChange(EMPTY_WORKSPACE(),{action:'import-drafts',drafts:[draft,{...draft,campaign:'second'}]});assert.deepEqual(w.drafts.map(d=>d.status),['draft','draft']);w=applyGrowthChange(w,{action:'review',id:w.drafts[0].id,decision:'approved'});w=applyGrowthChange(w,{action:'review',id:w.drafts[1].id,decision:'rejected'});assert.equal(summarizeGrowth(w).approved.length,1);assert.throws(()=>applyGrowthChange(w,{action:'review',id:w.drafts[0].id,decision:'rejected'}));});
test('reject contact fields and bad evidence URL',()=>{assert.throws(()=>normalizeDraft({...draft,copy:'email test@example.com'}));for(const url of ['http://example.com','https://localhost/','https://example.com/?secret=x','https://name:pass@example.com'])assert.throws(()=>normalizeSignal({title:'Source',note:'note',url}));assert.equal(normalizeSignal({title:'Source',note:'verified',url:'https://example.com/report'}).url,'https://example.com/report');});
test('generate repeat-safe drafts and no external action',()=>{const w=applyGrowthChange(EMPTY_WORKSPACE(),{action:'generate'});assert.equal(w.drafts.length,4);assert.equal(applyGrowthChange(w,{action:'generate'}).drafts.length,4);assert.throws(()=>applyGrowthChange(w,{action:'publish'}));});
test('reject unknown actions and oversized CSV',()=>{assert.throws(()=>parseCsv('x'.repeat(180001)));assert.throws(()=>applyGrowthChange(EMPTY_WORKSPACE(),{action:'send-email'}));});


test('campaign performance validates aggregate input and does not imply unique totals',()=>{const change={action:'import-campaigns',csv:'Campaign,Sessions,Signups,Activated users\nweekend-trip,100,20,10',start:'2026-11-01',end:'2026-11-30',source:'Synthetic QA'};const w=applyGrowthChange(EMPTY_WORKSPACE(),change);assert.deepEqual(summarizeGrowth(w).campaignReport.rows,[{campaign:'weekend-trip',sessions:100,signups:20,activated:10}]);assert.throws(()=>applyGrowthChange(w,change));assert.throws(()=>applyGrowthChange(EMPTY_WORKSPACE(),{...change,csv:'Campaign,Sessions,Signups,Activated users\nweekend-trip,100,-1,10'}));});

test('generated checklist is a real tagged target; approved draft stays pending until review',()=>{
    const w=applyGrowthChange(EMPTY_WORKSPACE(),{action:'generate'});
    const draft=w.drafts.find(d=>d.campaign==='group-trip-planning-checklist');
    assert.equal(draft.target,'/guides/group-trip-planning-checklist-india/');
    assert.equal(new URL(draft.url).searchParams.get('utm_source'),'seo');
    assert.equal(draft.status,'draft');
});
test('campaign report is aggregate, separates channels and rejects invalid dimensions',()=>{
    const rows=[
        {campaign:'weekend-trip',source:'SEO',event:'landing',count:40},
        {campaign:'weekend-trip',source:'SEO',event:'trip_created',count:5},
        {campaign:'weekend-trip',source:'Social',event:'landing',count:20},
        {campaign:'weekend-trip',source:'Social',event:'trip_join_completed',count:10},
        {campaign:'x@y.com',source:'SEO',event:'landing',count:1},
        {campaign:'bad-event',source:'SEO',event:'private_email',count:2},
        {campaign:'bad-count',source:'SEO',event:'landing',count:-1},
    ];
    assert.deepEqual(summarizeCampaignActions(rows),[
        {campaign:'weekend-trip',source:'Social',actions:{landing:20,trip_join_completed:10}},
        {campaign:'weekend-trip',source:'SEO',actions:{landing:40,trip_created:5}},
    ]);
});
