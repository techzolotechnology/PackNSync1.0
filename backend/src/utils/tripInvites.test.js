import { describe, it, expect, vi } from 'vitest';

const findUnique = vi.fn();
vi.mock('./prisma.js', () => ({ prisma: { tripInvite: { findUnique } } }));

const { isValidTripInvite, shareTripUrl, appShareTripUrl } = await import('./tripInvites.js');

describe('trip invites', () => {
    it('accepts only the current code for that trip', async () => {
        findUnique.mockResolvedValue({ tripId: 't1', code: 'ABCDEFGH23' });
        expect(await isValidTripInvite('t1', 'ABCDEFGH23')).toBe(true);
        expect(await isValidTripInvite('t1', 'WRONGCODE2')).toBe(false);
        expect(await isValidTripInvite('t1', '')).toBe(false);

        findUnique.mockResolvedValue(null);
        expect(await isValidTripInvite('t1', 'ABCDEFGH23')).toBe(false);
    });

    it('keeps website-originated share URLs on the website', () => {
        process.env.API_PUBLIC_URL = 'https://api.pickandsync.com/';
        expect(shareTripUrl({}, 't1')).toBe('https://pickandsync.com/trips/t1');
        expect(shareTripUrl({}, 't1', 'ABC')).toBe('https://pickandsync.com/trips/t1?invite=ABC');
        delete process.env.API_PUBLIC_URL;
    });

    it('builds app-aware links on the share domain when SHARE_BASE_URL is set', () => {
        process.env.API_PUBLIC_URL = 'https://api.pickandsync.com';
        process.env.SHARE_BASE_URL = 'https://go.pickandsync.com/';
        expect(shareTripUrl({}, 't1')).toBe('https://pickandsync.com/trips/t1');
        expect(appShareTripUrl({}, 't1')).toBe('https://go.pickandsync.com/t/t1?openApp=1');
        expect(appShareTripUrl({}, 't1', 'ABC')).toBe('https://go.pickandsync.com/t/t1?openApp=1&invite=ABC');
        delete process.env.SHARE_BASE_URL;
        delete process.env.API_PUBLIC_URL;
    });

    it('uses the backend preview route if the short-link service is not configured', () => {
        process.env.API_PUBLIC_URL = 'https://api.pickandsync.com';
        delete process.env.SHARE_BASE_URL;
        expect(appShareTripUrl({}, 'trip-1', 'JOIN')).toBe('https://api.pickandsync.com/share/trips/trip-1?openApp=1&invite=JOIN');
        delete process.env.API_PUBLIC_URL;
    });
});
