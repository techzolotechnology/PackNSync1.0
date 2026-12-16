import { beforeEach, describe, expect, it, vi } from 'vitest';

const { explorePlanCache } = vi.hoisted(() => ({
    explorePlanCache: { findUnique: vi.fn(), delete: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
}));

vi.mock('./prisma.js', () => ({ prisma: { explorePlanCache } }));

import { explorePlanCacheKey, getReusableExplorePlan, storeReusableExplorePlan } from './explorePlanCache.js';

const prefs = {
    destination: '  Old   Town  ',
    startDate: '2027-01-01',
    endDate: '2027-01-02',
    pace: 'balanced',
    budget: 'mid',
    travelerType: 'friends',
    interests: ['food', 'history'],
    notes: null,
};

beforeEach(() => vi.clearAllMocks());

describe('Explore itinerary database cache', () => {
    it('normalizes equivalent searches and shares only cache-safe preferences', () => {
        const equivalent = { ...prefs, destination: 'old town', startDate: '2028-02-10', endDate: '2028-02-11', interests: ['history', 'food'] };
        expect(explorePlanCacheKey(prefs)).toBe(explorePlanCacheKey(equivalent));
        expect(explorePlanCacheKey({ ...prefs, notes: 'near my home' })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, interests: ['food', 'my phone 555-1234'] })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, destination: 'kartik@example.com' })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, destination: '12 Main Street, Gurugram' })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, destination: '555-123-4567' })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, destination: '28.459500, 77.026600' })).toBeNull();
        expect(explorePlanCacheKey({ ...prefs, budget: 'budget' })).not.toBe(explorePlanCacheKey(prefs));
    });

    it('invalidates cached plans when the model changes', () => {
        const originalModel = process.env.EXPLORE_OPENAI_MODEL;
        let first;
        let second;
        try {
            process.env.EXPLORE_OPENAI_MODEL = 'model-a';
            first = explorePlanCacheKey(prefs);
            process.env.EXPLORE_OPENAI_MODEL = 'model-b';
            second = explorePlanCacheKey(prefs);
        } finally {
            if (originalModel === undefined) delete process.env.EXPLORE_OPENAI_MODEL;
            else process.env.EXPLORE_OPENAI_MODEL = originalModel;
        }
        expect(second).not.toBe(first);
    });

    it('returns a live cached result and deletes an expired result', async () => {
        const payload = { title: 'Cached', days: [] };
        explorePlanCache.findUnique.mockResolvedValueOnce({ payload, expiresAt: new Date(Date.now() + 60_000) })
            .mockResolvedValueOnce({ payload, expiresAt: new Date(Date.now() - 1) });

        await expect(getReusableExplorePlan(prefs)).resolves.toEqual(payload);
        await expect(getReusableExplorePlan(prefs)).resolves.toBeNull();
        expect(explorePlanCache.delete).toHaveBeenCalledWith({ where: { cacheKey: explorePlanCacheKey(prefs) } });
    });

    it('stores successful plans for 30 days and removes expired cache rows', async () => {
        await storeReusableExplorePlan(prefs, { title: 'Reusable', days: [] });
        const upsert = explorePlanCache.upsert.mock.calls[0][0];
        expect(upsert.create.cacheKey).toBe(explorePlanCacheKey(prefs));
        expect(upsert.create.payload).toEqual({ title: 'Reusable', days: [] });
        expect(upsert.create.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 24 * 60 * 60 * 1000);
        expect(explorePlanCache.deleteMany).toHaveBeenCalledOnce();
    });
});
