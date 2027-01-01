// INTENTIONALLY never run on production. Requires freshly migrated disposable local PostgreSQL.
import assert from 'node:assert/strict';
function localDisposable(value) {
    let u; try { u=new URL(value); } catch { return null; }
    return u.protocol==='postgresql:' && ['127.0.0.1','localhost','::1','[::1]'].includes(u.hostname) &&
        /^\/pas_promo_qa_[a-zA-Z0-9_]+$/.test(u.pathname) ? u : null;
}
const db=localDisposable(process.env.DATABASE_URL), direct=localDisposable(process.env.DIRECT_URL);
if(process.env.NODE_ENV!=='test'||!db||!direct||db.pathname!==direct.pathname||
  db.hostname!==direct.hostname || db.port!==direct.port) throw new Error('Refusing any non-disposable local PostgreSQL QA database');
const { prisma }=await import('../backend/src/utils/prisma.js');
const {creditPromo,debitWallet}=await import('../backend/src/utils/wallet.js');
const {awardNewYearSignupPromo,registrationPromoTimestamp,setNewYearSignupPromo,CAMPAIGN_ID}=await import('../backend/src/utils/newYearSignupPromo.js');
const startAt=new Date('2027-01-01T00:00:00Z'), now=new Date('2027-01-01T01:00:00Z');
const config={startAt,secret:'a1'.repeat(32)};
const txOpt={maxWait:60000,timeout:60000};
const tx=fn=>prisma.$transaction(fn,txOpt);
try {
    const dbInfo=await prisma.$queryRaw`SELECT current_database() AS db`;
    assert.equal(dbInfo[0].db,db.pathname.slice(1));
    assert.equal(await prisma.user.count(),0,'Requires empty disposable DB');
    assert.equal(await prisma.signupPromoClaim.count(),0,'Requires fresh campaign');
    const admin=await prisma.user.create({data:{email:'admin@qa.invalid',name:'Synthetic admin',role:'ADMIN'}});
    await Promise.all(Array.from({length:8},()=>tx(t=>setNewYearSignupPromo(t,{
        action:'start',expectedVersion:0,acknowledgement:'ENABLE INR 5000',adminId:admin.id,config,now,
    }))));
    assert.equal(await prisma.adminAuditLog.count({where:{action:'SIGNUP_PROMO_START'}}),1);
    const users=await Promise.all(Array.from({length:80},(_,i)=>tx(async t=>{
      const email='student'+i+'@qa.invalid';
      const signupPromoRegistrationAt=await registrationPromoTimestamp(t,{isRegister:true,channel:'email',email,now,config});
      return t.user.create({data:{name:'Synthetic student',email,createdAt:now,otpDeliveredByEmail:true,signupPromoRegistrationAt}});
    })));
    const award=(user)=>tx(t=>awardNewYearSignupPromo(t,{user,verifiedAt:now,config,creditPromo}));
    const results=await Promise.all(users.map(award));assert.equal(results.filter(Boolean).length,50);
    const claims=await prisma.signupPromoClaim.findMany({orderBy:{slot:'asc'}});
    assert.equal(claims.length,50);assert.equal(claims.reduce((sum,c)=>sum+c.amount,0),5000);
    assert.deepEqual(claims.map(c=>c.slot),Array.from({length:50},(_,i)=>i+1));
    const grants=await prisma.promoGrant.findMany({where:{referenceId:{startsWith:CAMPAIGN_ID+':'}}});
    assert.equal(grants.length,50);assert.equal(grants.reduce((sum,c)=>sum+c.amount,0),5000);
    assert.equal(await award(users.find(u=>u.id===claims[0].userId)),null);
    const recipient=claims[0].userId;
    await assert.rejects(debitWallet({userId:recipient,amount:100,type:'WITHDRAW',referenceId:'qa_withdraw',description:'Synthetic cash rejection'}),/Insufficient wallet balance/);
    const before=await prisma.wallet.findUnique({where:{userId:recipient}});assert.equal(before.balance,0);assert.equal(before.promoBalance,100);
    const spend=await debitWallet({userId:recipient,amount:100,type:'SPEND',referenceId:'qa_rental',description:'Synthetic rental wallet debit',provider:'INTERNAL',metadata:{bookingId:'qa_rental'}});
    assert.equal(spend.wallet.promoBalance,0);assert.equal(spend.wallet.balance,0);
    await tx(t=>setNewYearSignupPromo(t,{action:'pause',expectedVersion:1,adminId:admin.id,config,now}));
    await assert.rejects(tx(t=>setNewYearSignupPromo(t,{action:'start',expectedVersion:2,acknowledgement:'ENABLE INR 5000',adminId:admin.id,config,now})),/already been allocated/);
    console.log('Disposable PostgreSQL test passed: 80 parallel requests; exact 50 grants / ₹5000, replay denial, cash withdrawal denied, promo spend, one start audit, pause and exhausted resume denied.');
} finally { await prisma.$disconnect(); }
