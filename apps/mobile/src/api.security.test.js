import { describe, it, expect, vi, afterEach } from 'vitest';
vi.mock('./backendConfig',()=>({API_BASE_URL:'http://synthetic.invalid/api'}));
const response=(status,json)=>({ok:status<400,status,json:async()=>json});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
afterEach(()=>vi.unstubAllGlobals());
describe('customer mobile session lifecycle',()=>{
    it('does not resurrect a logged-out account after a delayed refresh',async()=>{
        vi.resetModules();
        const {api}=await import('./api.js');
        const waiting=deferred(),started=deferred();
        const fetcher=vi.fn(async(url,opts)=>{
            expect(opts.credentials).toBe('omit');
            if(url.endsWith('/auth/refresh')){started.resolve();return waiting.promise;}
            return response(401,{message:'synthetic expiry'});
        });
        vi.stubGlobal('fetch',fetcher);
        api.setToken('old-access','old-refresh');
        const saves=vi.fn();api.onRefreshTokenChange(saves);
        const req=api.get('/trips').catch(e=>e);
        await started.promise;
        api.setToken(null);
        waiting.resolve(response(200,{accessToken:'late-access',refreshToken:'late-refresh'}));
        expect((await req).status).toBe(401);
        expect(api.authorizationHeaders()).toEqual({});
        expect(saves).toHaveBeenLastCalledWith(null);
    });
    it('never returns a previous session response into a newly signed-in session',async()=>{
        vi.resetModules();
        const {api}=await import('./api.js');
        const waiting=deferred();
        vi.stubGlobal('fetch',vi.fn(()=>waiting.promise));
        api.setToken('old-access','old-refresh');
        const req=api.get('/trips').catch(e=>e);
        api.setToken('new-access','new-refresh');
        waiting.resolve(response(200,{data:['prior-account-fixture']}));
        expect((await req).status).toBe(401);
        expect(api.authorizationHeaders().Authorization).toBe('Bearer new-access');
    });
    it('uses one refresh for concurrent requests and keeps the current new session',async()=>{
        vi.resetModules();
        const {api}=await import('./api.js');let refreshes=0;
        vi.stubGlobal('fetch',vi.fn(async(url,opts)=>{
          if(url.endsWith('/auth/refresh')){refreshes++;return response(200,{accessToken:'new-access',refreshToken:'new-refresh'});}
          return opts.headers.Authorization==='Bearer new-access'?response(200,{data:'ok'}):response(401,{message:'expired'});
        }));
        api.setToken('old-access','old-refresh');
        const result=await Promise.all([api.get('/trips'),api.get('/wallet')]);
        expect(result).toEqual([{data:'ok'},{data:'ok'}]);expect(refreshes).toBe(1);
    });
});
