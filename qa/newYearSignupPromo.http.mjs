// Run ONLY on a clean, disposable, migrated local PostgreSQL QA database, during campaign window.
import assert from 'node:assert/strict';
const db=new URL(process.env.DATABASE_URL||'invalid:');
const direct=new URL(process.env.DIRECT_URL||'invalid:');
if(process.env.NODE_ENV!=='test'||db.protocol!=='postgresql:'||!['127.0.0.1','localhost'].includes(db.hostname)||
 !/^\/pas_promo_qa_[a-zA-Z0-9_]+$/.test(db.pathname)||db.hostname!==direct.hostname||db.port!==direct.port||
 db.pathname!==direct.pathname) throw new Error('Refusing non-disposable local DB.');
if(Date.now()<Date.parse('2027-01-01T00:00:00Z')||Date.now()>=Date.parse('2027-01-07T18:30:00Z'))throw new Error('One-off live-window QA fixture is only valid Jan 1–7 2027.');
Object.assign(process.env,{JWT_SECRET:'synthetic-only-auth-key',JWT_REFRESH_SECRET:'synthetic-only-refresh-key',
 SECRET_BOX_KEY:'synthetic-only-secretbox',ADMIN_MFA_REQUIRED:'true',ADMIN_ALERT_EMAILS:'invalid',
 NEW_YEAR_SIGNUP_PROMO_ENABLED:'true',NEW_YEAR_SIGNUP_PROMO_START_AT:'2027-01-01T00:00:00Z',
 NEW_YEAR_SIGNUP_PROMO_IDENTITY_SECRET:'ab'.repeat(32),REFERRAL_REWARD_INR:'0',
 EMAIL_PROVIDER:'zeptomail-api',ZEPTOMAIL_SEND_TOKEN:'synthetic-mail-only',ZEPTOMAIL_API_URL:'http://127.0.0.1:1',
 DISABLE_SMTP:'true',OTP_CONSOLE_FALLBACK:'false',CASHFREE_MOCK:'false'});
const received=new Map();let deniedOutbound=0;
globalThis.fetch=async (url,opts)=>{
 if(String(url)!=='http://127.0.0.1:1/v1.1/email'){deniedOutbound++;throw new Error('Unexpected outbound request blocked');}
 const payload=JSON.parse(opts.body);const code=payload.textbody?.match(/verification code is (\d{6})/i)?.[1];
 if(code)received.set(payload.to[0].email_address.address,code);
 return new Response('{"ok":true}',{status:200});
};
await import('express-async-errors');
const {default:express}=await import('express');
const {default:request}=await import('supertest');
const {prisma}=await import('../backend/src/utils/prisma.js');
const {authRouter}=await import('../backend/src/routes/auth.routes.js');
const {adminRouter}=await import('../backend/src/routes/admin.routes.js');
const {rentalRouter}=await import('../backend/src/routes/rental.routes.js');
const {walletRouter}=await import('../backend/src/routes/wallet.routes.js');
const {errorHandler}=await import('../backend/src/middleware/error.middleware.js');
const {signAccessToken}=await import('../backend/src/utils/jwt.js');
const {seal}=await import('../backend/src/utils/secretBox.js');
const {generateTotpSecret,currentStep,totpAt}=await import('../backend/src/utils/totp.js');
const prefix='/api/admin/signup-promo/new-year-2027';
const app=express();app.use(express.json());app.use('/api/auth',authRouter);app.use('/api/admin',adminRouter);
app.use('/api/rentals',rentalRouter);app.use('/api/wallet',walletRouter);app.use(errorHandler);
const api=request(app), auth=(req,token)=>req.set('Authorization','Bearer '+token);
async function signup(email,isRegister=true) {
 const sent=await api.post('/api/auth/request-otp').send({contact:email,name:'Synthetic tester',isRegister});
 assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.channel,'email');
 const code=received.get(email);assert.match(code,/^\d{6}$/);
 const verified=await api.post('/api/auth/verify-otp').send({contact:email,otpCode:code});
 assert.equal(verified.status,200,JSON.stringify(verified.body));return {body:verified.body,code};
}
try {
 const info=await prisma.$queryRaw`SELECT current_database() AS db`;
 assert.equal(info[0].db,db.pathname.slice(1));assert.equal(await prisma.user.count(),0);
 const secret=generateTotpSecret();
 const admin=await prisma.user.create({data:{email:'admin@qa.invalid',name:'Synthetic admin',role:'ADMIN',totpEnabled:true,totpSecret:seal(secret)}});
 const nonMfa=signAccessToken(admin.id);
 const old=await signup('old@qa.invalid');assert.equal(old.body.signupPromo,undefined);
 assert.equal(await prisma.signupPromoClaim.count(),0);
 assert.equal((await api.get(prefix)).status,401);
 assert.equal((await auth(api.get(prefix),old.body.accessToken)).status,403);
 assert.equal((await auth(api.get(prefix),nonMfa)).status,403);
 assert.equal((await auth(api.post(prefix+'/control'),nonMfa).send({action:'start',expectedVersion:0,acknowledgement:'ENABLE INR 5000'})).status,403);
 const mfa=await auth(api.post('/api/admin/2fa/verify'),nonMfa).send({code:totpAt(secret,currentStep())});
 assert.equal(mfa.status,200,JSON.stringify(mfa.body));const adminToken=mfa.body.data.accessToken;
 const prev=await auth(api.get(prefix),adminToken);assert.equal(prev.status,200);assert.equal(prev.body.data.active,false);
 assert.equal((await auth(api.post(prefix+'/control'),adminToken).send({action:'start',expectedVersion:0,acknowledgement:'bad'})).status,400);
 const start=await auth(api.post(prefix+'/control'),adminToken).send({action:'start',expectedVersion:0,acknowledgement:'ENABLE INR 5000',amount:9999,maxClaims:9999});
 assert.equal(start.status,200,JSON.stringify(start.body));assert.equal(start.body.data.open,true);assert.equal(start.body.data.creditInr,100);assert.equal(start.body.data.maxClaims,50);
 const fresh=await signup('new@qa.invalid');assert.equal(fresh.body.signupPromo.amount,100);
 const uid=fresh.body.user.id;const verified=await prisma.user.findUnique({where:{id:uid}});
 assert.ok(verified.firstEmailVerifiedAt);assert.ok(verified.signupPromoRegistrationAt);
 assert.equal((await api.post('/api/auth/verify-otp').send({contact:'new@qa.invalid',otpCode:fresh.code})).status,401);
 const oldMark=verified.firstEmailVerifiedAt.getTime();
 await auth(api.post('/api/auth/logout'),fresh.body.accessToken);
 const login=await signup('new@qa.invalid',false);assert.equal(login.body.signupPromo,undefined);
 assert.equal((await prisma.user.findUnique({where:{id:uid}})).firstEmailVerifiedAt.getTime(),oldMark);
 const userToken=login.body.accessToken;
 const balance=await auth(api.get('/api/wallet'),userToken);assert.equal(balance.status,200);assert.equal(balance.body.data.balance,0);assert.equal(balance.body.data.promoBalance,100);
 assert.equal((await auth(api.post('/api/wallet/withdraw'),userToken).send({amount:100,mode:'upi',upiId:'synthetic@invalid'})).status,400);
 assert.equal((await auth(api.post('/api/wallet/spend'),userToken).send({amount:100})).status,404);
 const host=await prisma.user.create({data:{email:'host@qa.invalid',name:'Synthetic rental host'}});
 const vehicle=await prisma.vehicle.create({data:{ownerId:host.id,make:'Synthetic',model:'Car',year:2024,type:'CAR',licensePlate:'QA-PROMO-001',seats:4,fuelType:'PETROL',transmission:'MANUAL',images:[],isVerified:true}});
 const startDate=new Date(Date.now()+86400000),endDate=new Date(Date.now()+172800000);
 const listing=await prisma.rentalListing.create({data:{vehicleId:vehicle.id,hostId:host.id,pricePerDay:100,location:'QA synthetic',availableFrom:startDate,availableTo:endDate,country:'IN',currency:'INR'}});
 const booking=await prisma.rentalBooking.create({data:{listingId:listing.id,renterId:uid,startDate,endDate,totalPrice:100,hostAmount:90,platformFee:10,status:'CONFIRMED'}});
 const quote=await auth(api.get('/api/rentals/bookings/'+booking.id+'/quote'),userToken);assert.equal(quote.status,200);
 const paid=await auth(api.post('/api/rentals/bookings/'+booking.id+'/pay'),userToken).send({method:'wallet',expectedAmount:100});
 assert.equal(paid.status,200,JSON.stringify(paid.body));
 const post=await prisma.wallet.findUnique({where:{userId:uid}});assert.equal(post.promoBalance,0);assert.equal(post.balance,0);
 assert.equal((await prisma.rentalBooking.findUnique({where:{id:booking.id}})).status,'PAID');
 const payment=await prisma.payment.findFirst({where:{userId:uid,status:'succeeded'}});assert.ok(payment);
 const refund=await auth(api.post('/api/admin/payments/'+payment.id+'/refund'),adminToken).send({});
 assert.equal(refund.status,200,JSON.stringify(refund.body));
 const after=await prisma.wallet.findUnique({where:{userId:uid}});assert.equal(after.promoBalance,100);assert.equal(after.balance,0);
 assert.equal((await prisma.rentalBooking.findUnique({where:{id:booking.id}})).status,'CANCELLED');
 const report=await auth(api.get(prefix),adminToken);assert.equal(report.body.data.claimed,1);assert.equal(report.body.data.awardedInr,100);assert.equal(report.body.data.unspentInr,100);assert.equal(report.body.data.reconciled,true);
 const pause=await auth(api.post(prefix+'/control'),adminToken).send({action:'pause',expectedVersion:1});
 assert.equal(pause.status,200);assert.equal(pause.body.data.open,false);
 const paused=await signup('paused@qa.invalid');assert.equal(paused.body.signupPromo,undefined);assert.equal(await prisma.signupPromoClaim.count(),1);
 assert.equal(await prisma.adminAuditLog.count({where:{targetType:'SIGNUP_PROMO'}}),2);assert.equal(deniedOutbound,0);
 console.log('HTTP QA PASS: anonymous/non-admin/no-MFA denied, actual synthetic TOTP session, guarded admin start/pause, old/paused registration no credit, delivered OTP signup exactly 100, replay/logout/relogin no repeat, wallet cash=0, cash withdraw denied, direct spend unmounted, eligible rental quote/pay, refund retains promo only, claim reconciliation, no outbound sends.');
} finally {await prisma.$disconnect();}
