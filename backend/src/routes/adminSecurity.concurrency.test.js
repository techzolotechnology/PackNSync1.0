import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import 'express-async-errors';
import request from 'supertest';
const fixtures=vi.hoisted(()=>({record:null,findUnique:vi.fn(),updateMany:vi.fn()}));
vi.mock('../utils/prisma.js',()=>({prisma:{user:{findUnique:fixtures.findUnique,updateMany:fixtures.updateMany}}}));
vi.mock('../utils/adminAlerts.js',()=>({requestContext:()=>({}),sendAdminAlert:vi.fn()}));
vi.mock('../utils/audit.js',()=>({logAdminAction:vi.fn(async()=>{})}));
import { adminSecurityRouter } from './adminSecurity.routes.js';
import { generateTotpSecret, currentStep, totpAt } from '../utils/totp.js';
import { seal } from '../utils/secretBox.js';
const app=express();
app.use(express.json());
app.use((req,_res,next)=>{req.user={id:'synthetic-admin',role:'ADMIN'};next();});
app.use('/2fa',adminSecurityRouter);
app.use((err,_req,res,_next)=>res.status(err.statusCode||500).json({code:err.errorCode,message:err.message}));
let secret;
beforeEach(()=>{
    vi.stubEnv('NODE_ENV','test');vi.stubEnv('JWT_SECRET','synthetic-test-key');vi.stubEnv('JWT_REFRESH_SECRET','synthetic-test-refresh');vi.stubEnv('SECRET_BOX_KEY','synthetic-test-box');
    secret=generateTotpSecret();
    fixtures.record={id:'synthetic-admin',name:'Synthetic',role:'ADMIN',totpEnabled:true,totpSecret:seal(secret),totpLastStep:null,totpBackupCodes:[]};
    fixtures.findUnique.mockReset();fixtures.updateMany.mockReset();
    fixtures.findUnique.mockImplementation(async()=>structuredClone(fixtures.record));
    fixtures.updateMany.mockImplementation(async({where,data})=>{
        if(where.totpSecret!==fixtures.record.totpSecret||where.totpEnabled!==fixtures.record.totpEnabled||
           (Object.hasOwn(where,'totpLastStep')&&where.totpLastStep!==fixtures.record.totpLastStep))return {count:0};
        fixtures.record={...fixtures.record,...data};return {count:1};
    });
});
afterEach(()=>vi.unstubAllEnvs());
describe('authenticator code single use',()=>{
    it('issues one session when concurrent synthetic requests use the same valid code',async()=>{
        const code=totpAt(secret,currentStep());
        // Force the same read snapshot for both requests to exercise the conditional update.
        const original=structuredClone(fixtures.record);
        fixtures.findUnique.mockResolvedValue(original);
        const results=await Promise.all([request(app).post('/2fa/verify').send({code}),request(app).post('/2fa/verify').send({code})]);
        expect(results.map(r=>r.status).sort()).toEqual([200,401]);
        expect(results.find(r=>r.status===401).headers['set-cookie']).toBeUndefined();
        expect(results.find(r=>r.status===200).body.data.accessToken).toBeTruthy();
        expect(fixtures.updateMany).toHaveBeenCalledTimes(2);
        expect(fixtures.record.totpLastStep).toBe(currentStep());
    });
});
