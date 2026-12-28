import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { createCookieWriteProtection } from './cookieWriteProtection.middleware.js';

const app = express();
app.use(cookieParser());
app.use(createCookieWriteProtection(['https://pickandsync.com','http://localhost:5173'], {production:true}));
const reached = vi.fn((_req,res)=>res.json({success:true}));
app.post('/api/wallet/withdraw', reached);
app.post('/api/auth/refresh', reached);
app.post('/api/payments/webhook', reached);
app.get('/api/public', reached);
app.use((err,_req,res,_next)=>res.status(err.statusCode||500).json({code:err.errorCode}));
describe('cookie write boundary uses server-enforced trust',()=>{
    it('rejects an unrelated origin before a simulated withdrawal handler can run',async()=>{
        reached.mockClear();
        const r=await request(app).post('/api/wallet/withdraw').set('Cookie','access_token=synthetic').set('Origin','https://untrusted.example').type('form').send({amount:1});
        expect(r.status).toBe(403);expect(r.body.code).toBe('CSRF_ORIGIN');expect(reached).not.toHaveBeenCalled();
    });
    it('accepts a trusted website cookie request and a valid trusted referer fallback',async()=>{
        for (const [key,value] of [['Origin','https://pickandsync.com'],['Referer','https://pickandsync.com/wallet']]) {
            const r=await request(app).post('/api/wallet/withdraw').set('Cookie','access_token=synthetic').set(key,value);
            expect(r.status).toBe(200);
        }
    });
    it('rejects missing, opaque and production HTTP origins with ambient credentials',async()=>{
        for(const origin of [undefined,'null','http://localhost:5173']){
            let req=request(app).post('/api/wallet/withdraw').set('Cookie','access_token=synthetic');
            if(origin!==undefined)req=req.set('Origin',origin);
            expect((await req).status).toBe(403);
        }
    });
    it('keeps explicit bearer API clients and unsigned public webhook routing compatible',async()=>{
        expect((await request(app).post('/api/wallet/withdraw').set('Authorization','Bearer synthetic').set('Origin','null')).status).toBe(200);
        expect((await request(app).post('/api/payments/webhook')).status).toBe(200);
        expect((await request(app).get('/api/public').set('Cookie','access_token=synthetic')).status).toBe(200);
    });
    it('requires trust for refresh cookies even if an explicit header is present',async()=>{
        expect((await request(app).post('/api/auth/refresh').set('Cookie','refresh_token=synthetic').set('Authorization','Bearer synthetic').set('Origin','https://untrusted.example')).status).toBe(403);
        expect((await request(app).post('/api/auth/refresh').set('Cookie','refresh_token=synthetic').set('Origin','https://pickandsync.com')).status).toBe(200);
    });
    it('does not treat a header that authenticate would ignore as an explicit bearer',async()=>{
        expect((await request(app).post('/api/wallet/withdraw').set('Cookie','access_token=synthetic').set('Authorization','bearer synthetic').set('Origin','https://untrusted.example')).status).toBe(403);
    });
});
