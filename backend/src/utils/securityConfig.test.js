import { describe, expect, it } from 'vitest';
import { allowsCredentialedCors, assertProductionSecrets, getPublicApiOrigin, isAllowedOrigin } from './securityConfig.js';

describe('runtime security configuration', () => {
    it('preserves the desktop opaque origin without granting it credentialed CORS', () => {
        const allowed = ['https://pickandsync.com'];
        expect(isAllowedOrigin(undefined, allowed)).toBe(true);
        expect(isAllowedOrigin('https://pickandsync.com', allowed)).toBe(true);
        expect(isAllowedOrigin('null', allowed)).toBe(true);
        expect(allowsCredentialedCors('null')).toBe(false);
        expect(allowsCredentialedCors('https://pickandsync.com')).toBe(true);
        expect(isAllowedOrigin('https://attacker.example', allowed)).toBe(false);
    });

    it('does not derive production API URLs from an untrusted Host header', () => {
        expect(getPublicApiOrigin({ isProduction: true, protocol: 'https', host: 'attacker.example' }))
            .toBe('https://api.pickandsync.com');
        expect(getPublicApiOrigin({ apiPublicUrl: 'https://api.example.test/', isProduction: true }))
            .toBe('https://api.example.test');
        expect(getPublicApiOrigin({ isProduction: false, protocol: 'http', host: 'localhost:3001' }))
            .toBe('http://localhost:3001');
    });

    it('requires separate strong JWT secrets only in production', () => {
        expect(() => assertProductionSecrets({ NODE_ENV: 'test' })).not.toThrow();
        expect(() => assertProductionSecrets({ NODE_ENV: 'production', JWT_SECRET: 'short', JWT_REFRESH_SECRET: 'also-short' }))
            .toThrow(/at least 32 characters/);
        const secret = 'a'.repeat(40);
        expect(() => assertProductionSecrets({ NODE_ENV: 'production', JWT_SECRET: secret, JWT_REFRESH_SECRET: secret }))
            .toThrow(/must be different/);
        expect(() => assertProductionSecrets({ NODE_ENV: 'production', JWT_SECRET: 'a'.repeat(40), JWT_REFRESH_SECRET: 'b'.repeat(40) }))
            .not.toThrow();
    });

    it('refuses unsafe financial simulation and disabled admin MFA configuration in production', () => {
        const env={NODE_ENV:'production',JWT_SECRET:'a'.repeat(40),JWT_REFRESH_SECRET:'b'.repeat(40)};
        expect(()=>assertProductionSecrets({...env,CASHFREE_MOCK:'true'})).toThrow(/simulation/);
        expect(()=>assertProductionSecrets({...env,ADMIN_MFA_REQUIRED:'false'})).toThrow(/MFA/);
        expect(()=>assertProductionSecrets({...env,CASHFREE_MOCK:'false',ADMIN_MFA_REQUIRED:'true'})).not.toThrow();
    });
});
