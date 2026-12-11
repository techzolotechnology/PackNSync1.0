import { describe, expect, it } from 'vitest';
import { broaderRentalRegion, rentalSearchTerms } from '../../../shared/rentalLocations.mjs';
import { rentalLocationFilter } from './rentalLocationFilter.js';
import { tripDiscoveryDates } from './tripDiscovery.js';

describe('public search discovery', () => {
    it('splits upcoming and past trips at midnight in India', () => {
        const justBefore = new Date('2026-12-10T18:29:59Z');
        const midnight = new Date('2026-12-10T18:30:00Z');
        expect(tripDiscoveryDates('upcoming', justBefore)).toEqual({ gte: new Date('2026-12-10') });
        expect(tripDiscoveryDates('upcoming', midnight)).toEqual({ gte: new Date('2026-12-11') });
        expect(tripDiscoveryDates('past', midnight)).toEqual({ lt: new Date('2026-12-11') });
        expect(tripDiscoveryDates(undefined, midnight)).toBeUndefined();
    });

    it('matches both names of a city and regional pickup names', () => {
        expect(rentalSearchTerms('Bengaluru, Karnataka, India')).toEqual(['Bengaluru', 'Bangalore']);
        expect(rentalSearchTerms('Haryana, India')).toEqual(expect.arrayContaining(['Safidon', 'Gurgaon', 'Faridabad']));
        expect(rentalLocationFilter('Gurugram, Haryana').OR).toEqual(expect.arrayContaining([
            { location: { equals: 'Gurgaon', mode: 'insensitive' } },
        ]));
        expect(broaderRentalRegion('Faridabad, Haryana, India')).toBe('Haryana');
        expect(broaderRentalRegion('Haryana, India')).toBeNull();
        expect(broaderRentalRegion('Mumbai')).toBeNull();
    });

    it('keeps an exact-text search for unknown places and neighborhoods', () => {
        expect(rentalLocationFilter('Indiranagar, Bengaluru')).toEqual({
            location: { contains: 'Indiranagar, Bengaluru', mode: 'insensitive' },
        });
    });
});
