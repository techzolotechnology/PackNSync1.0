import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';
import { readCampaignActions, recordWebsiteGrowth, probeCampaignReporting } from '../src/utils/websiteGrowthStore.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required for the isolated migration check.');
const url = new URL(databaseUrl);
if (!['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {
    throw new Error('Campaign migration test requires a disposable loopback-only PostgreSQL database.');
}
const schema = 'campaign_qa_' + randomUUID().replaceAll('-', '');
const base = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
url.searchParams.set('schema', schema);
let db, created = false;
const savedSwitch = process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED;
const event = {event:'trip_created',source:'SEO',landing:'Trip planner',market:'',vehicle:'',campaign:'qa-approved'};

async function applyMigration(name) {
    const sql = await readFile(new URL('../prisma/migrations/' + name + '/migration.sql', import.meta.url),'utf8');
    const parts = sql.split(';').map(p=>p.trim()).filter(Boolean).filter(p=>!/^(BEGIN|COMMIT)$/i.test(p));
    await db.$transaction(async tx=>{for (const statement of parts) await tx.$executeRawUnsafe(statement);});
}

try {
    process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED = 'true';
    await base.$executeRawUnsafe('CREATE SCHEMA "' + schema + '"');
    created = true;
    db = new PrismaClient({datasources:{db:{url:url.href}}});
    await applyMigration('20261123120000_website_growth');
    await applyMigration('20261228100000_growth_workspace');
    const state = JSON.stringify({drafts:[
        {campaign:'qa-approved',channel:'SEO',status:'approved'},
        {campaign:'qa-pending',channel:'SEO',status:'draft'},
    ]});
    await db.$executeRaw`INSERT INTO "growth_workspaces" ("id","state","updatedAt") VALUES ('pickandsync-growth', ${state}::jsonb, CURRENT_TIMESTAMP)`;
    // Verify the new backend works before its new schema exists.
    await recordWebsiteGrowth(db,event);
    assert.deepEqual(await readCampaignActions(db), {available:false,rows:[]});
    assert.equal((await db.websiteGrowthDaily.findFirst()).count,1);
    // Verify the additive migration is safe to retry and enables RLS.
    await applyMigration('20261228190000_website_campaign_growth');
    await applyMigration('20261228190000_website_campaign_growth');
    const [security] = await db.$queryRaw`SELECT relrowsecurity AS enabled FROM pg_class WHERE oid=to_regclass('"WebsiteCampaignDaily"')`;
    assert.equal(security.enabled,true);
    assert.deepEqual(await probeCampaignReporting(db), {status:'ready',migrationRecorded:false});
    await Promise.all([recordWebsiteGrowth(db,event),recordWebsiteGrowth(db,event)]);
    await recordWebsiteGrowth(db,{...event,campaign:'qa-pending'});
    await recordWebsiteGrowth(db,{...event,campaign:'qa-unknown'});
    await recordWebsiteGrowth(db,{...event,source:'Social'});
    assert.deepEqual(await readCampaignActions(db), {available:true,rows:[{campaign:'qa-approved',source:'SEO',event:'trip_created',count:2}]});
    assert.equal((await db.websiteGrowthDaily.aggregate({_sum:{count:true}}))._sum.count,6);
    // Verify the operational rollback switch and retained legacy metrics.
    process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED = 'false';
    await recordWebsiteGrowth(db,event);
    assert.deepEqual(await readCampaignActions(db), {available:false,rows:[]});
    assert.equal((await db.websiteGrowthDaily.aggregate({_sum:{count:true}}))._sum.count,7);
    assert.equal((await db.websiteCampaignDaily.findFirst()).count,2);
    console.log('Campaign migration, RLS, pre-migration fallback, approved key/source, atomic aggregate and rollback switch passed.');
} finally {
    if (savedSwitch === undefined) delete process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED;
    else process.env.WEBSITE_CAMPAIGN_REPORTING_ENABLED=savedSwitch;
    await db?.$disconnect();
    if(created && /^campaign_qa_[a-f0-9]{32}$/.test(schema))
        await base.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE');
    await base.$disconnect();
}
