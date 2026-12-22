import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUberOAuthState, verifyUberOAuthState } from './uberOAuthState.js';

const SECRET = 'uber-oauth-state-test-secret-at-least-32-characters';

afterEach(() => vi.unstubAllEnvs());

describe('Uber OAuth state', () => {
    it('signs an expiring state tied to one user and the callback audience', () => {
        const state = createUberOAuthState('synthetic-user-id', SECRET);
        expect(verifyUberOAuthState(state, SECRET)).toEqual({ userId: 'synthetic-user-id' });
    });

    it('rejects an unsigned/tampered state and a state signed with a different key', () => {
        const state = createUberOAuthState('synthetic-user-id', SECRET);
        const changed = `${state.slice(0, -1)}${state.endsWith('a') ? 'b' : 'a'}`;
        expect(() => verifyUberOAuthState(Buffer.from(JSON.stringify({ userId: 'victim' })).toString('base64url'), SECRET)).toThrow();
        expect(() => verifyUberOAuthState(changed, SECRET)).toThrow();
        expect(() => verifyUberOAuthState(state, `${SECRET}-wrong`)).toThrow();
    });

    it('rejects expired tokens and tokens without the OAuth purpose/audience', () => {
        const expired = jwt.sign({ purpose: 'uber-oauth', nonce: 'nonce' }, SECRET, {
            subject: 'synthetic-user-id', issuer: 'pickandsync-api', audience: 'uber-oauth-callback', expiresIn: -1,
        });
        const wrongPurpose = jwt.sign({ purpose: 'access', nonce: 'nonce' }, SECRET, {
            subject: 'synthetic-user-id', issuer: 'pickandsync-api', audience: 'uber-oauth-callback', expiresIn: '1m',
        });
        const wrongAudience = jwt.sign({ purpose: 'uber-oauth', nonce: 'nonce' }, SECRET, {
            subject: 'synthetic-user-id', issuer: 'pickandsync-api', audience: 'other', expiresIn: '1m',
        });
        expect(() => verifyUberOAuthState(expired, SECRET)).toThrow();
        expect(() => verifyUberOAuthState(wrongPurpose, SECRET)).toThrow('Invalid Uber OAuth state.');
        expect(() => verifyUberOAuthState(wrongAudience, SECRET)).toThrow();
    });

    it('requires a configured strong signing secret', () => {
        vi.stubEnv('JWT_SECRET', 'short');
        expect(() => createUberOAuthState('synthetic-user-id')).toThrow('not configured');
        expect(() => verifyUberOAuthState('invalid')).toThrow('Invalid Uber OAuth state.');
    });
});
