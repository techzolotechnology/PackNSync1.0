import { describe, expect, it } from 'vitest';
import { isTripPollDecisionReached } from './tripPollAnalytics.js';

describe('Trip Pakki Hai decision milestone', () => {
    it('fires only when confirmed votes reach the target', () => {
        expect(isTripPollDecisionReached({ count: 3, target: 3 })).toBe(true);
        expect(isTripPollDecisionReached({ count: 5, target: 3 })).toBe(true);
        expect(isTripPollDecisionReached({ count: 2, target: 3 })).toBe(false);
    });

    it('ignores missing or malformed poll counts', () => {
        for (const poll of [null, undefined, {}, { count: '3', target: 3 }, { count: 3, target: 0 }]) {
            expect(isTripPollDecisionReached(poll)).toBe(false);
        }
    });
});
