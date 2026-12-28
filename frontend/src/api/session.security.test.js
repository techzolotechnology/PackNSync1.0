import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
vi.mock('../config/backend.js',()=>({API_BASE_URL:'http://synthetic.invalid/api'}));
import api, { resetAuthSessionGeneration } from './index.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const ok=(config,data)=>({config,status:200,statusText:'OK',headers:{},data});
const fail=(config,status)=>Promise.reject(Object.assign(new Error('synthetic'),{config,response:{status,data:{},config}}));
let store, originalAdapter;
beforeEach(()=>{store=new Map();vi.stubGlobal('localStorage',{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)});resetAuthSessionGeneration();store.set('access_token','old');originalAdapter=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=originalAdapter;resetAuthSessionGeneration();vi.unstubAllGlobals();});
describe('web auth generation and refresh boundaries',()=>{
    it('does not overwrite a new session with a late refresh response',async()=>{
        const waiting=deferred(),started=deferred();
        api.defaults.adapter=async c=>{
            if(c.url==='/auth/refresh'){started.resolve();return waiting.promise.then(data=>ok(c,data));}
            return fail(c,401);
        };
        const req=api.get('/private-fixture').catch(e=>e);await started.promise;
        resetAuthSessionGeneration();store.set('access_token','new-login');
        waiting.resolve({accessToken:'late-old'});
        expect((await req).code).toBe('SESSION_CHANGED');
        expect(store.get('access_token')).toBe('new-login');
    });
    it('uses one token rotation for parallel expired requests',async()=>{
        let refreshes=0;
        api.defaults.adapter=async c=>{
            if(c.url==='/auth/refresh'){refreshes++;return ok(c,{accessToken:'new'});}
            if(c.headers.Authorization==='Bearer new')return ok(c,{data:'synthetic'});
            return fail(c,401);
        };
        const results=await Promise.all([api.get('/one'),api.get('/two')]);
        expect(results.map(x=>x.data.data)).toEqual(['synthetic','synthetic']);
        expect(refreshes).toBe(1);expect(store.get('access_token')).toBe('new');
    });
    it('does not clear the existing session for a temporary refresh failure',async()=>{
        api.defaults.adapter=async c=>c.url==='/auth/refresh'?Promise.reject(Object.assign(new Error('network'),{config:c})):fail(c,401);
        await expect(api.get('/private-fixture')).rejects.toThrow('network');
        expect(store.get('access_token')).toBe('old');
    });
});
