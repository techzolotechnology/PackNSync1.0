import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createCashfreeDigiLockerUrl,
    checkCashfreeAadhaar,
    fetchCashfreeDigiLockerStatus,
    isCashfreeRedirectUrl,
    verifyCashfreeDrivingLicense,
} from './cashfreeVerification.js';

const savedEnv = { ...process.env };

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    for (const key of Object.keys(process.env)) {
        if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
});

describe('Cashfree Secure ID client', () => {
    it('creates a DigiLocker consent URL with the expected authenticated request', async () => {
        process.env.CASHFREE_VERIFICATION_CLIENT_ID = 'client';
        process.env.CASHFREE_VERIFICATION_CLIENT_SECRET = 'secret';
        process.env.CASHFREE_VERIFICATION_ENV = 'sandbox';
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ url: 'https://verification.cashfree.com/dgl/test' }) });
        vi.stubGlobal('fetch', fetchMock);

        const result = await createCashfreeDigiLockerUrl({ verificationId: 'verify-123', redirectUrl: 'https://pickandsync.com/verify' });

        expect(result.url).toContain('cashfree.com');
        const [url, options] = fetchMock.mock.calls[0];
        expect(String(url)).toBe('https://sandbox.cashfree.com/verification/digilocker');
        expect(options.method).toBe('POST');
        expect(options.dispatcher).toBeUndefined();
        expect(options.headers).toMatchObject({ 'x-client-id': 'client', 'x-client-secret': 'secret' });
        expect(options.body).toBe(JSON.stringify({ verification_id: 'verify-123', document_requested: ['AADHAAR'], redirect_url: 'https://pickandsync.com/verify' }));
    });

    it('checks DigiLocker status and encodes the verification reference', async () => {
        process.env.CASHFREE_VERIFICATION_CLIENT_ID = 'client';
        process.env.CASHFREE_VERIFICATION_CLIENT_SECRET = 'secret';
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'AUTHENTICATED' }) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchCashfreeDigiLockerStatus('ref with space');

        expect(String(fetchMock.mock.calls[0][0])).toBe('https://sandbox.cashfree.com/verification/digilocker?verification_id=ref+with+space');
    });

    it('routes only Secure ID requests through the configured HTTPS tunnel', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        vi.stubEnv('CASHFREE_VERIFICATION_PROXY_URL', 'https://user:password@proxy.example.test:8443');
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'PENDING' }) });
        vi.stubGlobal('fetch', fetchMock);

        await fetchCashfreeDigiLockerStatus('proxy-check');
        const [url, options] = fetchMock.mock.calls[0];
        expect(url.hostname).toBe('sandbox.cashfree.com');
        expect(options.dispatcher.dispatch).toBeTypeOf('function');
        expect(options.headers).not.toHaveProperty('proxy-authorization');
    });

    it('fails without making a direct request if the configured proxy is insecure', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        vi.stubEnv('CASHFREE_VERIFICATION_PROXY_URL', 'http://user:password@proxy.example.test');
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);

        await expect(fetchCashfreeDigiLockerStatus('proxy-check')).rejects.toThrow('authenticated HTTPS proxy');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends driving licence number and date only to the provider', async () => {
        process.env.CASHFREE_VERIFICATION_CLIENT_ID = 'client';
        process.env.CASHFREE_VERIFICATION_CLIENT_SECRET = 'secret';
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'VALID' }) });
        vi.stubGlobal('fetch', fetchMock);

        await expect(verifyCashfreeDrivingLicense({ verificationId: 'verify-456', licenseNumber: 'DL12345678', dateOfBirth: '1990-01-02' })).resolves.toBe(true);

        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ verification_id: 'verify-456', dl_number: 'DL12345678', dob: '1990-01-02' });
    });

    it('checks the driving licence number and uses the document decision', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        const details = { verificationId: 'verify-456', licenseNumber: 'DL12345678', dateOfBirth: '1990-01-02' };
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce({ ok: true, json: async () => ({ dl_status: 'Driving License number is Valid', dl_number: 'DL-12345678' }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ dl_status: 'Driving License number is Invalid', status: 'SUCCESS' }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'VALID', dl_number: 'DL98765432' }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'SUCCESS' }) }));
        await expect(verifyCashfreeDrivingLicense(details)).resolves.toBe(true);
        await expect(verifyCashfreeDrivingLicense(details)).resolves.toBe(false);
        await expect(verifyCashfreeDrivingLicense(details)).resolves.toBe(false);
        await expect(verifyCashfreeDrivingLicense(details)).rejects.toMatchObject({ status: 422 });
    });

    it('verifies Aadhaar after consent and a successful document fetch for that session', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'AUTHENTICATED', document_consent: ['AADHAAR'] }) })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'SUCCESS', verification_id: 'demo-verified' }) });
        vi.stubGlobal('fetch', fetchMock);
        expect(await checkCashfreeAadhaar('demo-verified')).toBe('VERIFIED');
        expect(fetchMock.mock.calls[1][0].pathname).toBe('/verification/digilocker/document/AADHAAR');
        expect(fetchMock.mock.calls[1][0].searchParams.get('verification_id')).toBe('demo-verified');
    });

    it.each([
        [{ status: 'CONSENT_DENIED' }, 'REJECTED'],
        [{ status: 'AUTHENTICATED', document_consent: null }, 'REJECTED'],
        [{ status: 'PENDING' }, 'PROCESSING'],
    ])('does not fetch an Aadhaar document before consent', async (payload, expected) => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => payload });
        vi.stubGlobal('fetch', fetchMock);
        expect(await checkCashfreeAadhaar('demo-check')).toBe(expected);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        [{ code: 'validation_pending' }, 'PROCESSING'],
        [{ status: 'AADHAAR_NOT_LINKED' }, 'REJECTED'],
        [{ status: 'SUCCESS', verification_id: 'other-session' }, 'REJECTED'],
    ])('does not approve a pending or unsuccessful document retrieval', async (payload, expected) => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'AUTHENTICATED', document_consent: ['AADHAAR'] }) })
            .mockResolvedValueOnce({ ok: true, json: async () => payload }));
        expect(await checkCashfreeAadhaar('demo-check')).toBe(expected);
    });

    it('uses live Secure ID in production independently of the Payments environment', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        vi.stubEnv('CASHFREE_VERIFICATION_ENV', '');
        vi.stubEnv('CASHFREE_ENV', 'sandbox');
        vi.stubEnv('NODE_ENV', 'production');
        const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, json: async () => ({ message: 'provider detail' }) });
        vi.stubGlobal('fetch', fetchMock);
        await expect(fetchCashfreeDigiLockerStatus('demo-production')).rejects.toMatchObject({
            status: 401, message: 'Cashfree Secure ID request failed.',
        });
        expect(fetchMock.mock.calls[0][0].origin).toBe('https://api.cashfree.com');
        expect(fetchMock.mock.calls[0][1].redirect).toBe('error');
    });

    it('keeps the known IP rejection code without exposing the provider response', async () => {
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_ID', 'client');
        vi.stubEnv('CASHFREE_VERIFICATION_CLIENT_SECRET', 'secret');
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
            ok: false,
            status: 403,
            json: async () => ({ code: 'ip_validation_failed', message: 'Provider response details' }),
        }));

        await expect(fetchCashfreeDigiLockerStatus('demo-ip-check')).rejects.toMatchObject({
            status: 403, code: 'ip_validation_failed', message: 'Cashfree Secure ID request failed.',
        });
    });

    it('only accepts HTTPS provider links hosted by Cashfree', () => {
        expect(isCashfreeRedirectUrl('https://verification.cashfree.com/dgl')).toBe(true);
        expect(isCashfreeRedirectUrl('http://verification.cashfree.com/dgl')).toBe(false);
        expect(isCashfreeRedirectUrl('https://cashfree.com.attacker.example/dgl')).toBe(false);
    });
});
