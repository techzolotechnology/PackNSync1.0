import { describe, expect, it } from 'vitest';
import { safeNextPath, postAuthDestination } from './authContinuation.js';

describe('post-auth activation continuation', () => {
    it('stays on invited trips and create-trip drafts after email registration', () => {
        for (const pathname of ['/trips/create/', '/trips/sample-trip', '/trips/', '/tools/trip-cost-splitter/']) {
            expect(postAuthDestination({ isRegister: true, pathname })).toBeNull();
            expect(postAuthDestination({ isRegister: true, pathname, next:'/trips/other' })).toBeNull();
        }
    });
    it('restores an explicitly requested safe trip link, including invite state', () => {
        expect(postAuthDestination({ isRegister:true, pathname:'/', next:'/trips/test?invite=synthetic' }))
            .toBe('/trips/test?invite=synthetic');
        expect(postAuthDestination({ isRegister:false, pathname:'/', next:'/profile' })).toBe('/profile');
    });
    it('preserves the default premium onboarding for generic signup and trips for generic login', () => {
        expect(postAuthDestination({ isRegister:true, pathname:'/' })).toBe('/premium');
        expect(postAuthDestination({ isRegister:false, pathname:'/' })).toBe('/trips');
    });
    it('rejects external, protocol-relative, control and backslash destinations', () => {
        for (const value of ['https://evil.example', '//evil.example', '/\\evil.example', '/\nevil.example', '/a/..//evil.example', null]) {
            expect(safeNextPath(value)).toBeNull();
        }
    });
});
