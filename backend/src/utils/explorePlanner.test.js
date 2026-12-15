import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayCount, generateExploreItinerary } from './explorePlanner.js';

const prefs = {
    destination: 'Gurugram',
    startDate: '2027-01-01',
    endDate: '2027-01-02',
    pace: 'balanced',
    budget: 'mid',
    travelerType: 'friends',
    interests: ['food'],
};

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
});

describe('Explore itinerary planner', () => {
    it('returns the real date span so the API can enforce its 14-day limit', () => {
        expect(dayCount('2027-01-01', '2027-01-02')).toBe(2);
        expect(dayCount('2027-01-01', '2027-03-02')).toBe(61);
    });

    it('does not invent map pins when stop geocoding fails', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));

        const plan = await generateExploreItinerary(prefs);

        expect(plan.days).toHaveLength(2);
        expect(plan.days[0].stops.length).toBeGreaterThan(0);
        expect(plan.days.flatMap((day) => day.stops).every((stop) => stop.lat === null && stop.lng === null)).toBe(true);
    });

    it('keeps the planner’s scheduled order after real coordinates are found', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
            { lat: '28.4595', lon: '77.0266', display_name: 'Verified place, Gurugram' },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } })));

        const plan = await generateExploreItinerary(prefs);
        const stops = plan.days[0].stops;

        expect(stops.map((stop) => stop.startTime)).toEqual(['09:00', '11:00', '13:15', '15:00']);
        expect(stops.every((stop) => stop.lat === 28.4595 && stop.lng === 77.0266)).toBe(true);
    });
});
