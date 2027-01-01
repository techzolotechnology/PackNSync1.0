import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { campaignConfig, campaignOpen, canonicalPromoEmail, registrationPromoTimestamp, awardNewYearSignupPromo, setNewYearSignupPromo,
    readNewYearSignupPromo, CAMPAIGN_ID, END_EXCLUSIVE, MAX_CLAIMS } from '../backend/src/utils/newYearSignupPromo.js';
const startAt = new Date('2027-01-01T10:00:00.000Z');
const now = new Date('2027-01-01T12:00:00.000Z');
const env = { NEW_YEAR_SIGNUP_PROMO_ENABLED:'true', NEW_YEAR_SIGNUP_PROMO_START_AT:startAt.toISOString(),
  NEW_YEAR_SIGNUP_PROMO_IDENTITY_SECRET:'ab'.repeat(32) };
const config = campaignConfig(env);
const fingerprint=createHmac('sha256',config.secret).update(CAMPAIGN_ID+':key').digest('hex');
const user = (n, props={}) => ({ id:'u'+n, email:'person'+n+'@sample.org', role:'USER', isBanned:false,
  createdAt:startAt, signupPromoRegistrationAt:startAt, firstEmailVerifiedAt:null, otpDeliveredByEmail:true, ...props });
function simulator(active=true) {
    let state = { claims: [], grants: [], campaign:{id:CAMPAIGN_ID,active,version:0,
      activatedAt:active?startAt:null,lastChangeAt:active?startAt:null,identityKeyFingerprint:active?fingerprint:null},
      audits:[], aliases: false, creditFail: false, auditFail:false };
    let tail = Promise.resolve();
    const transact = (fn) => {
        const op = tail.then(async () => {
            const local = structuredClone(state);
            const tx = {
                $queryRaw: async (strings) => strings.join('').includes('signup_promo_campaigns')
                  ? [local.campaign] : local.aliases ? [1] : [],
                signupPromoCampaign: {
                    findUnique: async()=>local.campaign,
                    update: async ({data})=>{const v=data.version?.increment || 0;
                      local.campaign={...local.campaign,...data,version:local.campaign.version+v};return local.campaign;}
                },
                adminAuditLog:{create:async({data})=>{if(local.auditFail)throw new Error('audit unavailable');
                  local.audits.push(data);return data;}},
                signupPromoClaim: {
                    count:async()=>local.claims.length,
                    findFirst: async ({where,orderBy}) => orderBy ? local.claims.at(-1) || null :
                      local.claims.find(c=>where.OR.some(o=>Object.entries(o).every(([k,v])=>c[k]===v))) || null,
                    create: async ({data}) => {
                        assert.ok(data.slot >= 1 && data.slot <= 50); assert.equal(data.amount,100);
                        assert.ok(!local.claims.some(c=>c.slot===data.slot || c.identityHash===data.identityHash || c.userId===data.userId));
                        local.claims.push(data); return data;
                    },
                },
            };
            const creditPromo = async (args) => {
                assert.equal(args.tx,tx); assert.equal(args.amount,100); assert.equal(args.source,'OFFER'); assert.equal(args.expiresAt,null);
                if (local.creditFail) throw new Error('test injected failure');
                const grant={id:'g'+args.userId,amount:args.amount,remaining:args.amount};
                local.grants.push(grant); return {grant,duplicate:false};
            };
            const value=await fn(tx, creditPromo); state=local; return value;
        });
        tail=op.catch(()=>{}); return op;
    };
    return {
        award:(u,overrides={})=>transact((tx,creditPromo)=>awardNewYearSignupPromo(tx,{user:u,verifiedAt:now,config,creditPromo,...overrides})),
        state:()=>state, setAliases:v=>{state.aliases=v}, fail:v=>{state.creditFail=v}, failAudit:v=>{state.auditFail=v},
        control:(overrides={})=>transact(tx=>setNewYearSignupPromo(tx,{action:'start',expectedVersion:0,
          acknowledgement:'ENABLE INR 5000',adminId:'admin',now,config,...overrides})),
    };
}
test('configuration default off, strict UTC window, cap and hard Jan7 cutoff',()=>{
  assert.equal(campaignConfig({}),null);assert.equal(campaignConfig({...env,NEW_YEAR_SIGNUP_PROMO_ENABLED:'false'}),null);
  assert.equal(campaignConfig({...env,NEW_YEAR_SIGNUP_PROMO_START_AT:'2027-01-01'}),null);
  assert.equal(campaignConfig({...env,NEW_YEAR_SIGNUP_PROMO_IDENTITY_SECRET:'abc'}),null);
  assert.equal(campaignConfig({...env,NEW_YEAR_SIGNUP_PROMO_START_AT:'2027-01-08T00:00:00Z'}),null);
  assert.equal(campaignOpen(config,new Date(END_EXCLUSIVE-1)),true);
  assert.equal(campaignOpen(config,END_EXCLUSIVE),false);assert.equal(campaignOpen(config,new Date(startAt-1)),false);
});
test('canonical identity excludes obvious aliases and disposable/test addresses',()=>{
  assert.equal(canonicalPromoEmail(' Test.User+label@Googlemail.COM '),'testuser@gmail.com');
  assert.equal(canonicalPromoEmail('student+label@sample.org'),null);
  assert.equal(canonicalPromoEmail('x@mailinator.com'),null);
  assert.equal(canonicalPromoEmail('x@example.com'),null);
  assert.equal(canonicalPromoEmail('u@sample.org'),'u@sample.org');
});
test('new registration only, actual email delivery only while admin enabled',async()=>{
  const p={$queryRaw:async()=>[{active:true,activatedAt:startAt,identityKeyFingerprint:fingerprint}]};
  assert.deepEqual(await registrationPromoTimestamp(p,{isRegister:true,channel:'email',email:'u@sample.org',now,config}),now);
  for(const o of [{isRegister:false},{channel:'console'},{config:null},{now:END_EXCLUSIVE},{email:'u@example.com'}])
    assert.equal(await registrationPromoTimestamp(p,{isRegister:true,channel:'email',email:'u@sample.org',now,config,...o}),null);
  p.$queryRaw=async()=>[{active:false}];
  assert.equal(await registrationPromoTimestamp(p,{isRegister:true,channel:'email',email:'u@sample.org',now,config}),null);
});
test('first verified new user only; old, banned, staff, disabled, closed, console/retry not rewarded',async()=>{
  const s=simulator();
  const alters=[{signupPromoRegistrationAt:null},{firstEmailVerifiedAt:startAt},{role:'ADMIN'},{isBanned:true},
     {createdAt:new Date(startAt-1)},{otpDeliveredByEmail:false},{signupPromoRegistrationAt:new Date(now.getTime()+1)}];
  for(const a of alters)assert.equal(await s.award(user(1,a)),null);
  assert.equal(await s.award(user(1),{config:null}),null);
  assert.equal(await s.award(user(1),{verifiedAt:END_EXCLUSIVE}),null);
  assert.equal(s.state().claims.length,0);
});
test('serialized concurrency allocates exactly 50 slots once, never exceeds ₹5000',async()=>{
  const s=simulator();let rs=await Promise.all(Array.from({length:80},(_,n)=>s.award(user(n))));
  assert.equal(rs.filter(Boolean).length,MAX_CLAIMS);
  assert.deepEqual(s.state().claims.map(c=>c.slot),Array.from({length:50},(_,i)=>i+1));
  assert.equal(s.state().grants.reduce((a,g)=>a+g.amount,0),5000);
  assert.equal(await s.award(user(0)),null);assert.equal(s.state().claims.length,50);
});
test('same account and same canonical address cannot claim extra; alias legacy match denied',async()=>{
  const s=simulator();const one=user(1,{email:'T.est+promo@gmail.com'}),two=user(2,{email:'test@googlemail.com'});
  let rs=await Promise.all([s.award(one),s.award(one),s.award(two)]);
  assert.equal(rs.filter(Boolean).length,1);assert.equal(s.state().claims.length,1);
  s.setAliases(true);assert.equal(await s.award(user(3,{email:'another@gmail.com'})),null);
});
test('failed credit rolls back claim and allocation; retry succeeds once',async()=>{
  const s=simulator();s.fail(true);
  await assert.rejects(s.award(user(1)),/test injected failure/);
  assert.equal(s.state().claims.length,0);assert.equal(s.state().grants.length,0);
  s.fail(false);assert.equal((await s.award(user(1))).slot,1);assert.equal(await s.award(user(1)),null);
});
test('identity key rotation cannot reset dedup',async()=>{
  const s=simulator();await s.award(user(1));
  assert.equal(await s.award(user(2),{config:{...config,secret:'cd'.repeat(32)}}),null);
  assert.equal(s.state().claims.length,1);
});
test('admin aggregate reports awarded, remaining and discrepancy without PII',async()=>{
  const client={signupPromoCampaign:{findUnique:async()=>({active:true,version:1,activatedAt:startAt,identityKeyFingerprint:fingerprint})},signupPromoClaim:{aggregate:async()=>({_count:{_all:2},_sum:{amount:200}})},
     promoGrant:{aggregate:async()=>({_count:{_all:2},_sum:{amount:200,remaining:150}})}};
  const report=await readNewYearSignupPromo(client,env,now);assert.equal(report.remainingSlots,48);assert.equal(report.awardedInr,200);
  assert.equal(report.unspentInr,150);assert.equal(report.reconciled,true);
  assert.equal(JSON.stringify(report).includes(env.NEW_YEAR_SIGNUP_PROMO_IDENTITY_SECRET),false);
  client.promoGrant.aggregate=async()=>({_count:{_all:1},_sum:{amount:100,remaining:100}});
  assert.equal((await readNewYearSignupPromo(client,env,now)).reconciled,false);
});

test('admin start must be explicitly acknowledged, configured, within window and version guarded; replay is idempotent',async()=>{
  const s=simulator(false);
  assert.equal(await s.award(user(1)),null);
  await assert.rejects(s.control({acknowledgement:'yes'}),/Invalid promotion/);
  await assert.rejects(s.control({config:null}),/not configured/);
  await assert.rejects(s.control({now:END_EXCLUSIVE}),/window has closed/);
  const rs=await Promise.all(Array.from({length:10},()=>s.control()));
  assert.equal(rs.filter(Boolean).length,1);assert.equal(s.state().audits.length,1);
  assert.equal(s.state().campaign.version,1);
  assert.equal(await s.award(user(1)),null); // registration before admin activation
  const fresh=user(2,{createdAt:now,signupPromoRegistrationAt:now});
  assert.equal((await s.award(fresh)).slot,1);
  assert.equal(await s.control({action:'pause',expectedVersion:1}),true);
  assert.equal(await s.award(user(3,{createdAt:now,signupPromoRegistrationAt:now})),null);
  await assert.rejects(s.control({expectedVersion:1}),/state changed/);
  assert.equal(await s.control({expectedVersion:2}),true);
  assert.equal(s.state().audits.length,3);
  assert.equal(s.state().campaign.activatedAt.getTime(),now.getTime());
});
test('audit failure rolls back admin activation; exhausted campaign cannot be resumed',async()=>{
  const s=simulator(false);s.failAudit(true);
  await assert.rejects(s.control(),/audit unavailable/);assert.equal(s.state().campaign.active,false);
  s.failAudit(false);await s.control();
  await Promise.all(Array.from({length:50},(_,n)=>s.award(user(n,{createdAt:now,signupPromoRegistrationAt:now}))));
  assert.equal(s.state().claims.length,50);await s.control({action:'pause',expectedVersion:1});
  await assert.rejects(s.control({expectedVersion:2}),/already been allocated/);
});
