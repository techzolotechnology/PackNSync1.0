import { beforeEach, describe, expect, test, vi } from 'vitest';
import express from 'express';
import 'express-async-errors';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { readFileSync } from 'node:fs';
const fixture=vi.hoisted(()=>({row:null,audits:[],campaignMissing:false,users:{regular:{id:'regular',role:'USER',totpEnabled:true},admin:{id:'admin',role:'ADMIN',totpEnabled:true},unconfigured:{id:'unconfigured',role:'ADMIN',totpEnabled:false}}}));
vi.mock('../utils/prisma.js',()=>{
    const db={
      user:{findUnique:async({where})=>fixture.users[where.id]||null},
      growthWorkspace:{
        findUnique:async()=>fixture.row,
        create:async({data})=>{if(fixture.row){const e=new Error('duplicate');e.code='P2002';throw e;} fixture.row=structuredClone(data);return fixture.row;},
        updateMany:async({where,data})=>{if(fixture.row?.version!==where.version)return {count:0};fixture.row={...fixture.row,state:structuredClone(data.state),version:fixture.row.version+1};return {count:1};},
      },
      adminAuditLog:{create:async({data})=>{fixture.audits.push(data);return data;}},
      $queryRaw:async(strings)=>{
        if(strings.join('').includes('WebsiteCampaignDaily')) {
            if(fixture.campaignMissing) throw {code:'P2010',meta:{code:'42P01'}};
            return [{campaign:'test-campaign',source:'Community',event:'trip_created',count:2}];
        }
        return [{creators:4,members:3,distinct:6}];
      },
      $transaction:async(fn)=>fn(db),
    };
    return {prisma:db};
});
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { requireAdminMfa } from '../middleware/adminMfa.middleware.js';
import { adminGrowthPipelineRouter } from './adminGrowthPipeline.routes.js';
const app=express();app.use(express.json());app.use('/admin/growth-pipeline',authenticate,authorize('ADMIN'),requireAdminMfa,adminGrowthPipelineRouter);
app.use((err,_req,res,_next)=>res.status(err.statusCode||500).json({message:err.message,code:err.errorCode}));
const secret='synthetic-test-only-not-a-production-secret';
function auth(id,mfaAt=Date.now()){return 'Bearer '+jwt.sign({sub:id,mfaAt},secret,{expiresIn:'5m'});}
const base='/admin/growth-pipeline';
const send=(payload,token=auth('admin'))=>request(app).post(base+'/change').set('Authorization',token).send(payload);
const draft={title:'Draft test',copy:'Plan together.',channel:'Community',target:'/trips/create/',campaign:'test-campaign',status:'approved'};
beforeEach(()=>{process.env.JWT_SECRET=secret;process.env.ADMIN_MFA_REQUIRED='true';fixture.row=null;fixture.audits=[];fixture.campaignMissing=false;});
describe('Growth marketing API with existing real auth and MFA middleware, mocked DB',()=>{
    test('production mount is after admin role and MFA',()=>{
        const src=readFileSync(new URL('./admin.routes.js',import.meta.url),'utf8');
        expect(src.indexOf("adminRouter.use(authenticate, authorize('ADMIN'))")).toBeGreaterThan(-1);
        expect(src.indexOf('adminRouter.use(requireAdminMfa)')).toBeGreaterThan(src.indexOf("adminRouter.use(authenticate, authorize('ADMIN'))"));
        expect(src.indexOf("adminRouter.use('/growth-pipeline', adminGrowthPipelineRouter)")).toBeGreaterThan(src.indexOf('adminRouter.use(requireAdminMfa)'));
    });
    test('anonymous, ordinary user, admin with incomplete or stale MFA are denied',async()=>{
        expect((await request(app).get(base)).status).toBe(401);
        expect((await request(app).get(base).set('Authorization',auth('regular'))).status).toBe(403);
        expect((await request(app).get(base).set('Authorization',auth('admin',0))).body.code).toBe('MFA_REQUIRED');
        expect((await request(app).get(base).set('Authorization',auth('unconfigured'))).body.code).toBe('MFA_SETUP_REQUIRED');
        expect((await send({version:0,action:'generate'},auth('admin',Date.now()-13*3600*1000))).status).toBe(403);
        expect(fixture.row).toBeNull();
    });
    test('verified admin gets only aggregate activation with no-store',async()=>{
        const r=await request(app).get(base).set('Authorization',auth('admin'));
        expect(r.status).toBe(200);expect(r.headers['cache-control']).toBe('no-store');
        expect(r.body.data.activation).toMatchObject({distinct:6,creators:4,members:3,target:100});
        expect(r.body.data.search).toBeNull();expect(r.body.data.version).toBe(0);
        expect(r.body.data.campaignActionsAvailable).toBe(true);
        expect(r.body.data.campaignActions).toEqual([{campaign:'test-campaign',source:'Community',actions:{trip_created:2}}]);
    });
    test('rolling schema gap leaves activation and workspace available, with explicit reporting status',async()=>{
        fixture.campaignMissing=true;
        const r=await request(app).get(base).set('Authorization',auth('admin'));
        expect(r.status).toBe(200);
        expect(r.body.data.activation.distinct).toBe(6);
        expect(r.body.data.campaignActionsAvailable).toBe(false);
        expect(r.body.data.campaignActions).toEqual([]);
    });
    test('mutations validate payload, audit changes and reject stale modifications',async()=>{
        expect((await send({version:0,action:'publish'})).status).toBe(400);
        const first=await send({version:0,action:'import-drafts',drafts:[draft]});
        expect(first.status).toBe(200);expect(first.body.data.drafts[0].status).toBe('draft');
        expect(first.body.data.approved).toHaveLength(0);expect(fixture.audits).toHaveLength(1);
        const id=first.body.data.drafts[0].id;
        expect((await send({version:0,action:'review',id,decision:'approved'})).status).toBe(409);
        const review=await send({version:1,action:'review',id,decision:'approved'});
        expect(review.status).toBe(200);expect(review.body.data.approved).toHaveLength(1);
        expect(fixture.row.version).toBe(2);expect(fixture.audits).toHaveLength(2);
    });
    test('disallow non-JSON mutations and prevent personal contact import',async()=>{
        expect((await request(app).post(base+'/change').set('Authorization',auth('admin')).type('form').send('version=0&action=generate')).status).toBe(415);
        expect((await send({version:0,action:'add-draft',draft:{...draft,copy:'Contact test@example.com'}})).status).toBe(400);
        expect(fixture.row).toBeNull();
    });
});
