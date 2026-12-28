import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import jwt from 'jsonwebtoken';
import express from 'express';
import 'express-async-errors';
import request from 'supertest';
const fixtures=vi.hoisted(()=>({findUnique:vi.fn()}));
vi.mock('../utils/prisma.js',()=>({prisma:{user:{findUnique:fixtures.findUnique}}}));
import { authenticate, optionalAuth } from './auth.middleware.js';
import { hasVerifiedAdminMfa, requireAdminMfaForAdmin } from './adminMfa.middleware.js';
const secret='local-test-only-not-production';
const admin={id:'synthetic-admin',role:'ADMIN',totpEnabled:true};
const token=(mfaAt)=>'Bearer '+jwt.sign({sub:admin.id,...(mfaAt!==undefined?{mfaAt}:{})},secret,{expiresIn:'5m'});
const app=express();
app.get('/public',optionalAuth,(req,res)=>res.json({effectiveRole:req.user?.role||null}));
app.post('/shared',authenticate,requireAdminMfaForAdmin,(req,res)=>res.json({ok:true}));
app.use((err,_req,res,_next)=>res.status(err.statusCode||500).json({code:err.errorCode}));
beforeEach(()=>{vi.stubEnv('JWT_SECRET',secret);vi.stubEnv('ADMIN_MFA_REQUIRED','true');vi.stubEnv('NODE_ENV','test');fixtures.findUnique.mockReset();fixtures.findUnique.mockResolvedValue(admin);});
afterEach(()=>vi.unstubAllEnvs());
describe('shared admin permission boundaries',()=>{
    it('pre-MFA public session behaves as ordinary user; verified session retains admin privileges',async()=>{
        expect((await request(app).get('/public').set('Authorization',token())).body.effectiveRole).toBe('USER');
        expect((await request(app).get('/public').set('Authorization',token(Date.now()))).body.effectiveRole).toBe('ADMIN');
    });
    it('does not attach a banned identity on optional auth',async()=>{
        fixtures.findUnique.mockResolvedValue({...admin,isBanned:true});
        expect((await request(app).get('/public').set('Authorization',token(Date.now()))).body.effectiveRole).toBeNull();
    });
    it('rejects privileged shared operations without current MFA and accepts verified admin',async()=>{
        expect((await request(app).post('/shared').set('Authorization',token())).status).toBe(403);
        expect((await request(app).post('/shared').set('Authorization',token(Date.now()))).status).toBe(200);
        expect((await request(app).post('/shared').set('Authorization',token(Date.now()+600000))).status).toBe(403);
    });
    it('maintains ordinary user access and cannot disable MFA in production',async()=>{
        fixtures.findUnique.mockResolvedValue({id:admin.id,role:'USER'});
        expect((await request(app).post('/shared').set('Authorization',token())).status).toBe(200);
        vi.stubEnv('NODE_ENV','production');vi.stubEnv('ADMIN_MFA_REQUIRED','false');
        expect(hasVerifiedAdminMfa(admin,{})).toBe(false);
    });
});
