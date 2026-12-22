import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dayCount, generateExploreItinerary, getOpenAiPlannerStatus } from './explorePlanner.js';

const { getReusableExplorePlan, storeReusableExplorePlan } = vi.hoisted(() => ({
    getReusableExplorePlan: vi.fn(),
    storeReusableExplorePlan: vi.fn(),
}));

vi.mock('./explorePlanCache.js', () => ({ getReusableExplorePlan, storeReusableExplorePlan }));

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
    vi.restoreAllMocks();
    vi.useRealTimers();
});

beforeEach(() => {
    getReusableExplorePlan.mockClear();
    storeReusableExplorePlan.mockClear();
    getReusableExplorePlan.mockResolvedValue(null);
    storeReusableExplorePlan.mockResolvedValue(undefined);
});

describe('Explore itinerary planner', () => {
    it('returns the real date span so the API can enforce its 14-day limit', () => {
        expect(dayCount('2027-01-01', '2027-01-02')).toBe(2);
        expect(dayCount('2027-01-01', '2027-03-02')).toBe(61);
    });

    it('leaves generic fallback recommendations unpinned when Places is unavailable', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);

        const plan = await generateExploreItinerary(prefs);

        expect(plan.days).toHaveLength(2);
        expect(plan.days[0].stops.length).toBeGreaterThan(0);
        expect(plan.days.flatMap((day) => day.stops).every((stop) => stop.lat === null && stop.lng === null)).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('uses unique Google Places coordinates and preserves the suggested schedule', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
        const fetch = vi.fn(async () => new Response(JSON.stringify({
            status: 'OK',
            results: [
                {
                    place_id: 'cafe-1', name: 'Verified Cafe', formatted_address: 'Sector 29, Gurugram', types: ['cafe'],
                    geometry: { location: { lat: 28.4595, lng: 77.0266 } },
                    opening_hours: { periods: [{ open: { day: 5, time: '0800' }, close: { day: 5, time: '1800' } }] },
                },
                { place_id: 'museum-1', name: 'Verified Museum', formatted_address: 'Civil Lines, Gurugram', types: ['museum', 'tourist_attraction'], geometry: { location: { lat: 28.47, lng: 77.03 } } },
            ],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        vi.stubGlobal('fetch', fetch);

        const plan = await generateExploreItinerary(prefs);
        const stops = plan.days[0].stops;

        expect(stops.map((stop) => stop.startTime)).toEqual(['09:00', '11:00', '13:15']);
        expect(stops[0]).toMatchObject({ name: 'Verified Cafe', lat: 28.4595, lng: 77.0266 });
        expect(stops[1]).toMatchObject({ name: 'Verified Museum', lat: 28.47, lng: 77.03 });
        expect(new Set(stops.filter((stop) => stop.lat != null).map((stop) => `${stop.lat},${stop.lng}`)).size).toBe(2);
        expect(fetch).toHaveBeenCalledTimes(5); // broad query plus one targeted lookup per unmatched stop
        expect(plan.source).toBe('heuristic+google_places');
    });

    it('looks up an unmatched itinerary stop by its own name', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
        const fetch = vi.fn()
            .mockResolvedValueOnce(new Response(JSON.stringify({
                choices: [{ message: { content: JSON.stringify({ days: [{ dayNumber: 1, stops: [
                    { name: 'Riverside Cafe', category: 'food', startTime: '10:00', endTime: '11:00' },
                    { name: 'Clock Tower', category: 'sightseeing', startTime: '11:30', endTime: '12:30' },
                ] }] }) } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ZERO_RESULTS', results: [] }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'OK', results: [{
                place_id: 'riverside-cafe', name: 'Riverside Cafe', formatted_address: 'Gurugram', types: ['cafe'],
                geometry: { location: { lat: 28.46, lng: 77.03 } },
            }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'OK', results: [{
                place_id: 'clock-tower', name: 'Clock Tower', formatted_address: 'Gurugram', types: ['tourist_attraction'],
                geometry: { location: { lat: 28.47, lng: 77.04 } },
            }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        vi.stubGlobal('fetch', fetch);

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(fetch).toHaveBeenCalledTimes(4); // AI + broad Places + one targeted query for each stop
        expect(plan.days[0].stops[0]).toMatchObject({ name: 'Riverside Cafe', lat: 28.46, lng: 77.03 });
        expect(plan.days[0].stops[1]).toMatchObject({ name: 'Clock Tower', lat: 28.47, lng: 77.04 });
    });

    it('does not assign a mapped place when its known hours do not cover the planned visit', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            status: 'OK',
            results: [{
                place_id: 'late-cafe', name: 'Late Cafe', types: ['cafe'],
                geometry: { location: { lat: 28.4595, lng: 77.0266 } },
                opening_hours: { periods: [{ open: { day: 5, time: '1000' }, close: { day: 5, time: '1800' } }] },
            }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });
        expect(plan.days[0].stops[0]).toMatchObject({ startTime: '09:00', lat: null, lng: null });
    });

    it('maps Places API (New) results when opening periods use hour and minute fields', async () => {
        vi.stubEnv('OPENAI_API_KEY', '');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', 'test-key');
        const fetch = vi.fn()
            .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'REQUEST_DENIED' }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            }))
            .mockResolvedValueOnce(new Response(JSON.stringify({
                places: [{
                    id: 'new-cafe',
                    displayName: { text: 'Verified New Cafe' },
                    formattedAddress: 'Gurugram',
                    types: ['cafe'],
                    location: { latitude: 28.4595, longitude: 77.0266 },
                    regularOpeningHours: { periods: [{
                        open: { day: 5, hour: 8, minute: 0 },
                        close: { day: 5, hour: 18, minute: 0 },
                    }] },
                }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
            .mockImplementation(() => new Response(JSON.stringify({ places: [] }), {
                status: 200, headers: { 'Content-Type': 'application/json' },
            }));
        vi.stubGlobal('fetch', fetch);

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(plan.days[0].stops[0]).toMatchObject({
            name: 'Verified New Cafe',
            startTime: '09:00',
            lat: 28.4595,
            lng: 77.0266,
        });
        expect(plan.source).toBe('heuristic+google_places');
    });

    it('ignores model coordinates and rejects malformed model times', async () => {
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        const fetch = vi.fn(async (_url, options) => {
            const request = JSON.parse(options.body);
            expect(request.model).toBe('gpt-6-luna');
            expect(request.reasoning_effort).toBe('none');
            expect(request.max_completion_tokens).toBeGreaterThan(0);
            expect(request.messages[1].content).toContain('family');
            return new Response(JSON.stringify({
                choices: [{ message: { content: JSON.stringify({ days: [{ dayNumber: 1, stops: [
                    { name: 'Unverified place', lat: 40.7, lng: -74, startTime: '9am', endTime: 'later' },
                    { name: 'Second place', startTime: '11:00', endTime: '12:00' },
                ] }] }) } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        });
        vi.stubGlobal('fetch', fetch);

        const plan = await generateExploreItinerary({ ...prefs, travelerType: 'family', endDate: prefs.startDate });
        expect(plan.days[0].stops[0]).toMatchObject({ lat: null, lng: null, startTime: null, endTime: null });
        expect(plan.source).toBe('openai');
    });

    it('uses the low-cost planner model with compact inputs and a date-sized output cap', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('EXPLORE_OPENAI_MODEL', '');
        vi.stubEnv('OPENAI_MODEL', 'gpt-4o-mini');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        let request;
        vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
            request = JSON.parse(options.body);
            return new Response(JSON.stringify({
                choices: [{ message: { content: JSON.stringify({ days: [{ dayNumber: 1, stops: [
                    { name: 'Park' }, { name: 'Garden' },
                ] }] }) } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }));

        await generateExploreItinerary({
            ...prefs,
            endDate: prefs.startDate,
            notes: 'x'.repeat(500),
        });

        expect(request.model).toBe('gpt-6-luna');
        expect(request.reasoning_effort).toBe('none');
        expect(request.max_completion_tokens).toBe(559);
        expect(request.response_format).toEqual({ type: 'json_object' });
        const compactInput = JSON.parse(request.messages[1].content);
        expect(compactInput).toMatchObject({ destination: 'Gurugram', days: 1, pace: 'balanced' });
        expect(compactInput.note).toHaveLength(240);
        expect(request.messages[0].content).not.toContain('Dehradun');
        expect(request.messages[0].content).not.toContain('Malaysia');
        expect(request.messages[0].content).toContain('2-3 short points separated by newlines');
        expect(request.messages[0].content).toContain('stayArea');
        expect(request.messages[1].content).not.toContain('2027-01-01');
        expect(storeReusableExplorePlan).toHaveBeenCalledOnce();
    });

    it('reuses a matching database itinerary and rechecks mapped places for the requested dates', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        const fetch = vi.fn();
        vi.stubGlobal('fetch', fetch);
        getReusableExplorePlan.mockResolvedValue({
            title: 'Old title',
            summary: 'Old summary',
            days: [{ dayNumber: 1, title: 'Day 1: local highlights', summary: 'Morning: visit the museum.\nAfternoon: stroll the garden.', stayArea: 'Old Town', stops: [{ name: 'Museum' }, { name: 'Garden' }] }],
        });

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(fetch).not.toHaveBeenCalled();
        expect(plan.source).toBe('cached AI');
        expect(plan.title).toBe('Gurugram · 1-day plan');
        expect(plan.days[0]).toMatchObject({ stayArea: 'Old Town', summary: 'Morning: visit the museum.\nAfternoon: stroll the garden.' });
        expect(plan.days[0].stops).toHaveLength(2);
        expect(storeReusableExplorePlan).not.toHaveBeenCalled();
    });

    it('turns older single-paragraph cached summaries into a few short points', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        getReusableExplorePlan.mockResolvedValue({
            days: [{ dayNumber: 1, summary: 'Visit the museum. Walk the riverside. Have dinner nearby. Explore one more place.' }],
        });

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(plan.days[0].summary.split('\n')).toEqual([
            'Visit the museum.',
            'Walk the riverside.',
            'Have dinner nearby.',
        ]);
    });

    it('labels provider failure as a starter plan instead of asking for an already configured key', async () => {
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            error: { message: 'You have no credits remaining.', type: 'insufficient_quota' },
        }), { status: 429, headers: { 'Content-Type': 'application/json' } })));

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(plan.source).toBe('heuristic');
        expect(plan.summary).toContain('AI planning is unavailable right now');
        expect(plan.summary).not.toContain('Add OpenAI key');
    });

    it('reports provider cooldown, avoids repeat calls, and recovers after cooldown', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(Date.now() + 6 * 60 * 1000));
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        expect(getOpenAiPlannerStatus()).toEqual({ configured: true, available: false, status: 'unknown' });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const failedFetch = vi.fn(async () => new Response(JSON.stringify({
            error: { message: 'You have no credits remaining.', type: 'insufficient_quota' },
        }), { status: 429, headers: { 'Content-Type': 'application/json' } }));
        vi.stubGlobal('fetch', failedFetch);

        await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });
        expect(getOpenAiPlannerStatus()).toEqual({ configured: true, available: false, status: 'unavailable' });
        await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });
        expect(failedFetch).toHaveBeenCalledOnce();

        vi.setSystemTime(new Date(Date.now() + 6 * 60 * 1000));
        expect(getOpenAiPlannerStatus()).toEqual({ configured: true, available: false, status: 'unknown' });
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ title: 'AI itinerary', days: [{ dayNumber: 1, stops: [
                { name: 'Verified suggestion' }, { name: 'Second verified suggestion' },
            ] }] }) } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

        const recovered = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });
        expect(recovered.source).toBe('openai');
        expect(getOpenAiPlannerStatus()).toEqual({ configured: true, available: true, status: 'available' });
    });

    it('falls back instead of caching an incomplete model response', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(Date.now() + 12 * 60 * 1000));
        vi.stubEnv('OPENAI_API_KEY', 'sk-test-key');
        vi.stubEnv('GOOGLE_PLACES_API_KEY', '');
        vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ days: [{ dayNumber: 1, stops: [{ name: 'Only one stop' }] }] }) } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

        const plan = await generateExploreItinerary({ ...prefs, endDate: prefs.startDate });

        expect(plan.source).toBe('heuristic');
        expect(plan.summary).toContain('AI planning is unavailable right now');
    });
});
