/**
 * AI day-by-day trip planner for Explore.
 * Uses OpenAI when configured; otherwise a structured heuristic plan.
 */

import { isOpenAiConfigured } from './exploreLlm.js';
import { googlePlacesTextSearch, isGooglePlacesConfigured } from './exploreGooglePlaces.js';
import { getReusableExplorePlan, storeReusableExplorePlan } from './explorePlanCache.js';

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const OPENAI_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_PLANNER_MODEL = 'gpt-6-luna';
let openAiCooldownUntil = 0;
let openAiLastStatus = 'unknown';
let openAiLastCheckedAt = 0;

const PACE_STOPS = { relaxed: 2, balanced: 3, packed: 4 };
const BUDGET_HINT = {
    budget: 'prefer free/cheap eats, public spots, local markets',
    mid: 'mix of popular mid-range cafes, attractions, and dinners',
    luxury: 'premium hotels vibes, fine dining, private experiences (realistic names)',
};
const TRAVELER_HINT = {
    solo: 'solo-friendly, safe, flexible pacing',
    couple: 'romantic / shared experiences, quieter evenings',
    family: 'kid-friendly, shorter walks, earlier evenings',
    friends: 'group-friendly, lively spots, shared meals',
    work: 'cafes with Wi‑Fi, lighter evenings, efficient routing',
    backpacker: 'hostels areas, cheap eats, public transport friendly',
};

export function getOpenAiPlannerStatus() {
    const configured = isOpenAiConfigured();
    const now = Date.now();
    if (!configured) {
        openAiCooldownUntil = 0;
        openAiLastStatus = 'unknown';
        openAiLastCheckedAt = 0;
        return { configured, available: false, status: 'unconfigured' };
    }
    if (now < openAiCooldownUntil) return { configured, available: false, status: 'unavailable' };
    const age = now - openAiLastCheckedAt;
    const status = age >= 0 && age < OPENAI_COOLDOWN_MS ? openAiLastStatus : 'unknown';
    return { configured, available: status === 'available', status };
}

function canAttemptOpenAi() {
    const status = getOpenAiPlannerStatus();
    return status.configured && status.status !== 'unavailable';
}

function markOpenAiFailure() {
    openAiLastCheckedAt = Date.now();
    openAiLastStatus = 'unavailable';
    openAiCooldownUntil = openAiLastCheckedAt + OPENAI_COOLDOWN_MS;
}

function markOpenAiSuccess() {
    openAiCooldownUntil = 0;
    openAiLastStatus = 'available';
    openAiLastCheckedAt = Date.now();
}

function dayCount(startDate, endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    start.setHours(12, 0, 0, 0);
    end.setHours(12, 0, 0, 0);
    const diff = Math.round((end - start) / 86400000) + 1;
    return Math.max(1, diff);
}

function datePlus(startDate, offsetDays) {
    const d = new Date(startDate);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().slice(0, 10);
}

async function chatJson(system, user, maxCompletionTokens = 1000) {
    const key = process.env.OPENAI_API_KEY.trim();
    const res = await fetch(OPENAI_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${key}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: process.env.EXPLORE_OPENAI_MODEL || DEFAULT_PLANNER_MODEL,
            reasoning_effort: 'none',
            temperature: 0.3,
            max_completion_tokens: maxCompletionTokens,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: system },
                { role: 'user', content: user },
            ],
        }),
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`OpenAI ${res.status}: ${errText.slice(0, 200)}`);
    }
    const data = await res.json();
    return JSON.parse(data.choices?.[0]?.message?.content || '{}');
}

function assertCompleteAiPlan(raw, daysWanted) {
    if (!Array.isArray(raw?.days) || raw.days.length !== daysWanted
        || raw.days.some((day) => !Array.isArray(day?.stops)
            || day.stops.filter((stop) => typeof stop?.name === 'string' && stop.name.trim()).length < 2)) {
        throw new Error('OpenAI returned an incomplete itinerary.');
    }
}

function normalizeDay(src, dayNumber, prefs) {
    const stopsPerDay = PACE_STOPS[prefs.pace] || 4;
    const stopsSrc = Array.isArray(src?.stops) ? src.stops : [];
    const parseTime = (value) => /^\d{2}:\d{2}$/.test(String(value || ''))
        && Number(value.slice(0, 2)) < 24 && Number(value.slice(3, 5)) < 60
        ? String(value)
        : null;
    const stops = stopsSrc.slice(0, stopsPerDay).map((rawStop, idx) => {
        const stop = rawStop && typeof rawStop === 'object' && !Array.isArray(rawStop) ? rawStop : {};
        return {
            sortOrder: idx,
            name: String(stop.name || `Stop ${idx + 1}`).slice(0, 120),
            address: stop.address ? String(stop.address).slice(0, 240) : null,
            // Model supplied coordinates are untrusted; only Places results add map pins.
            lat: null,
            lng: null,
            startTime: parseTime(stop.startTime),
            endTime: parseTime(stop.endTime),
            category: stop.category ? String(stop.category).slice(0, 40) : 'activity',
            reason: stop.reason ? String(stop.reason).slice(0, 220) : null,
            energy: ['low', 'medium', 'high'].includes(stop.energy) ? stop.energy : 'medium',
            notes: stop.notes ? String(stop.notes).slice(0, 240) : null,
        };
    });

    while (stops.length < Math.min(2, stopsPerDay)) {
        stops.push({
            sortOrder: stops.length,
            name: `${prefs.destination} highlight`,
            address: prefs.destination,
            lat: null,
            lng: null,
            startTime: `${10 + stops.length}:00`,
            endTime: `${11 + stops.length}:30`,
            category: 'sightseeing',
            reason: 'Fills the day based on your pace.',
            energy: 'medium',
            notes: null,
        });
    }

    return {
        dayNumber,
        title: String(src?.title || `Day ${dayNumber} in ${prefs.destination}`).slice(0, 120),
        theme: src?.theme ? String(src.theme).slice(0, 80) : null,
        summary: src?.summary ? (String(src.summary)
            .split(/\r?\n|(?<=[.!?])\s+/)
            .map((point) => point.replace(/^[-•*]\s*/, '').trim())
            .filter(Boolean)
            .slice(0, 3)
            .map((point) => point.slice(0, 70))
            .join('\n') || null) : null,
        stayArea: src?.stayArea ? String(src.stayArea).slice(0, 80) : null,
        stops,
    };
}

function normalizePlanPayload(raw, prefs) {
    const daysWanted = dayCount(prefs.startDate, prefs.endDate);
    const daysIn = Array.isArray(raw?.days) ? raw.days : [];
    const days = [];

    for (let i = 0; i < daysWanted; i += 1) {
        const src = daysIn.find((day) => Number(day?.dayNumber) === i + 1) || daysIn[i] || {};
        days.push(normalizeDay(src, i + 1, prefs));
    }

    return {
        title: String(raw?.title || `${prefs.destination} · ${daysWanted}-day plan`).slice(0, 140),
        summary: String(raw?.summary || `A ${prefs.pace} ${prefs.travelerType} plan for ${prefs.destination}.`).slice(0, 160),
        days,
    };
}

function heuristicPlan(prefs) {
    const daysWanted = dayCount(prefs.startDate, prefs.endDate);
    const stopsPerDay = PACE_STOPS[prefs.pace] || 4;
    const interests = prefs.interests?.length
        ? prefs.interests
        : ['food', 'views', 'local culture'];
    const templates = [
        { category: 'cafe', name: 'Morning café', energy: 'low', start: '09:00', end: '10:30' },
        { category: 'sightseeing', name: 'Signature landmark', energy: 'medium', start: '11:00', end: '13:00' },
        { category: 'food', name: 'Local lunch spot', energy: 'low', start: '13:15', end: '14:30' },
        { category: 'outdoors', name: 'Park / viewpoint walk', energy: 'medium', start: '15:00', end: '17:00' },
        { category: 'food', name: 'Dinner neighborhood', energy: 'low', start: '19:00', end: '21:00' },
        { category: 'nightlife', name: 'Evening hangout', energy: 'high', start: '21:15', end: '22:30' },
    ];

    const days = [];
    for (let i = 0; i < daysWanted; i += 1) {
        const interest = interests[i % interests.length];
        const picks = templates.slice(0, stopsPerDay).map((t, idx) => ({
            sortOrder: idx,
            name: `${prefs.destination} · ${t.name} (${interest})`,
            address: `${prefs.destination}, India`,
            lat: null,
            lng: null,
            startTime: t.start,
            endTime: t.end,
            category: t.category,
            reason: `Fits a ${prefs.pace} ${prefs.travelerType} day focused on ${interest}. ${BUDGET_HINT[prefs.budget]}.`,
            energy: t.energy,
            notes: null,
        }));
        days.push({
            dayNumber: i + 1,
            title: `Day ${i + 1}: ${interest} & ${prefs.destination}`,
            theme: interest,
            summary: `${prefs.destination} highlights for a ${prefs.pace} day.`,
            stayArea: null,
            stops: picks,
        });
    }

    return {
        title: `${prefs.destination} · ${daysWanted}-day ${prefs.travelerType} plan`,
        summary: `Starter plan for ${prefs.destination} (${prefs.pace} pace, ${prefs.budget} budget). AI planning is unavailable right now; these are activity suggestions, so verify venues and opening hours before travelling.`,
        days,
        source: 'heuristic',
    };
}

function weeklyPeriodsContain(periods, date, startTime, endTime) {
    if (!Array.isArray(periods) || periods.length === 0 || !startTime || !endTime) return true;
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    const toMinute = (value) => {
        if (!/^\d{2}:\d{2}$/.test(value || '')) return null;
        const [hour, minute] = value.split(':').map(Number);
        return hour * 60 + minute;
    };
    const start = toMinute(startTime);
    const end = toMinute(endTime);
    if (start == null || end == null) return true;
    return periods.some((period) => {
        const open = toMinute(period.openTime);
        const close = toMinute(period.closeTime);
        if (period.openDay !== day || open == null || close == null) return false;
        if (period.closeDay === day) return start >= open && end <= close;
        return start >= open;
    });
}

function categoryFits(stop, place) {
    const types = (place.categories || []).join(' ').toLowerCase();
    const category = String(stop.category || '').toLowerCase();
    if (['food', 'cafe'].includes(category)) return /restaurant|cafe|bakery|food|meal_takeaway/.test(types);
    if (category === 'outdoors') return /park|natural_feature|campground|beach/.test(types);
    if (category === 'shopping') return /store|shopping_mall|market/.test(types);
    if (category === 'nightlife') return /bar|night_club|restaurant/.test(types);
    if (['sightseeing', 'culture', 'activity'].includes(category)) return /tourist_attraction|museum|art_gallery|church|hindu_temple|mosque|museum|point_of_interest/.test(types);
    return true;
}

function budgetFits(place, budget) {
    if (place.priceLevel == null) return true;
    if (budget === 'budget') return place.priceLevel <= 1;
    if (budget === 'mid') return place.priceLevel <= 2;
    return true;
}

function distanceSquared(a, b) {
    const latScale = Math.cos((a.lat * Math.PI) / 180);
    return ((a.lat - b.lat) ** 2) + (((a.lng - b.lng) * latScale) ** 2);
}

async function enrichStopsWithPlaces(plan, prefs) {
    if (!isGooglePlacesConfigured()) return plan;
    try {
        const query = `${prefs.destination} ${[...(prefs.interests || []), 'popular attractions', 'restaurants', 'cafes', 'parks'].join(' ')}`;
        const places = await googlePlacesTextSearch({ query, limit: 20 });
        const unused = Array.isArray(places) ? [...places] : [];
        const usedIds = new Set();
        let fallbackLookups = 0;
        let mappedPlaceCount = 0;
        const days = [];
        for (const day of plan.days) {
            let previousPlace = null;
            const stops = [];
            for (const stop of day.stops) {
                const date = datePlus(prefs.startDate, day.dayNumber - 1);
                const eligible = (source) => source.filter((place) => !usedIds.has(place.placeId || place.id)
                    && categoryFits(stop, place)
                    && budgetFits(place, prefs.budget)
                    && weeklyPeriodsContain(place.openingPeriods, date, stop.startTime, stop.endTime));
                let candidates = eligible(unused);
                let place = candidates.length
                    ? (previousPlace
                        ? candidates.reduce((best, item) => distanceSquared(previousPlace, item) < distanceSquared(previousPlace, best) ? item : best)
                        : candidates[0])
                    : null;

                // One targeted retry per unmatched stop improves map coverage without unbounded Places API calls.
                if (!place && fallbackLookups < Math.min(12, plan.days.reduce((total, item) => total + item.stops.length, 0))) {
                    fallbackLookups += 1;
                    let targeted = [];
                    try {
                        targeted = await googlePlacesTextSearch({ query: `${stop.name} ${prefs.destination}`, limit: 5 });
                    } catch (error) {
                        console.warn('[explorePlanner] targeted Places lookup failed:', error.message);
                    }
                    candidates = eligible(Array.isArray(targeted) ? targeted : []);
                    place = candidates.length
                        ? (previousPlace
                            ? candidates.reduce((best, item) => distanceSquared(previousPlace, item) < distanceSquared(previousPlace, best) ? item : best)
                            : candidates[0])
                        : null;
                }

                if (!place) {
                    stops.push({ ...stop, lat: null, lng: null });
                    continue;
                }
                usedIds.add(place.placeId || place.id);
                const unusedIndex = unused.findIndex((candidate) => (candidate.placeId || candidate.id) === (place.placeId || place.id));
                if (unusedIndex >= 0) unused.splice(unusedIndex, 1);
                previousPlace = place;
                mappedPlaceCount += 1;
                stops.push({
                    ...stop,
                    name: place.name,
                    address: place.address || null,
                    lat: place.lat,
                    lng: place.lng,
                    reason: `Verified Google Maps place${place.rating ? ` · rated ${place.rating}/5` : ''}. Check current hours before visiting.`,
                });
            }
            days.push({ ...day, stops });
        }
        return mappedPlaceCount
            ? { ...plan, days, source: `${plan.source || 'plan'}+google_places` }
            : plan;
    } catch (error) {
        console.warn('[explorePlanner] Google Places enrichment failed:', error.message);
        return plan;
    }
}

/**
 * Generate a full multi-day itinerary.
 */
export async function generateExploreItinerary(prefs) {
    const daysWanted = dayCount(prefs.startDate, prefs.endDate);
    const stopsPerDay = PACE_STOPS[prefs.pace] || 4;

    let raw;
    let source = 'heuristic';

    const cached = await getReusableExplorePlan(prefs);
    if (cached && typeof cached === 'object') {
        const plan = normalizePlanPayload(cached, prefs);
        plan.title = `${prefs.destination} · ${daysWanted}-day plan`;
        plan.summary = `A ${prefs.pace} ${prefs.travelerType} plan for ${prefs.destination}.`;
        const enriched = await enrichStopsWithPlaces({ ...plan, source: 'cached AI' }, prefs);
        return { ...enriched, dayCount: daysWanted };
    }

    if (canAttemptOpenAi()) {
        try {
            raw = await chatJson(
                `Plan ${daysWanted} simple days. JSON only: {"title":"","summary":"max 100 chars","days":[{"dayNumber":1,"title":"max 50 chars","theme":"","summary":"2-3 short points separated by newlines, max 160 chars total; each point <=70 chars","stayArea":"suggested overnight neighborhood, max 60 chars","stops":[{"name":"","address":"","startTime":"HH:MM","endTime":"HH:MM","category":"cafe|food|sightseeing|outdoors|shopping|nightlife|culture|activity","reason":"max 50 chars","energy":"low|medium|high"}]}]}. Make points practical and sequential, naming the morning/afternoon highlights or nearby places. Give 2-${stopsPerDay} useful stops/day in geographic order. Say where to go and a practical area to stay; do not invent hotel bookings. Keep it plain, no dates, no coordinates, no extra fields.`,
                JSON.stringify({
                    destination: prefs.destination,
                    days: daysWanted,
                    pace: prefs.pace,
                    paceGuidance: prefs.pace === 'relaxed' ? 'lighter mornings, early finish' : prefs.pace === 'packed' ? 'more stops, but allow breaks' : 'balanced activity and rest',
                    budget: prefs.budget,
                    traveler: prefs.travelerType,
                    travelerGuidance: TRAVELER_HINT[prefs.travelerType] || '',
                    budgetGuidance: BUDGET_HINT[prefs.budget] || '',
                    interests: (prefs.interests || []).slice(0, 8),
                    ...(prefs.notes ? { note: prefs.notes.slice(0, 240) } : {}),
                }),
                260 + daysWanted * (125 + stopsPerDay * 58),
            );
            assertCompleteAiPlan(raw, daysWanted);
            source = 'openai';
            markOpenAiSuccess();
            const normalized = normalizePlanPayload(raw, prefs);
            await storeReusableExplorePlan(prefs, normalized);
            raw = normalized;
        } catch (err) {
            console.warn('[explorePlanner] LLM failed, heuristic:', err.message);
            markOpenAiFailure();
            raw = heuristicPlan(prefs);
            source = 'heuristic';
        }
    } else {
        raw = heuristicPlan(prefs);
    }

    let plan = { ...normalizePlanPayload(raw, prefs), source };
    plan = await enrichStopsWithPlaces(plan, prefs);
    return { ...plan, source: plan.source || source, dayCount: daysWanted };
}

/**
 * Regenerate one day or the whole plan.
 */
export async function regenerateExploreItinerary(prefs, existingPlan, dayNumber = null) {
    if (dayNumber == null) {
        return generateExploreItinerary(prefs);
    }

    if (!canAttemptOpenAi()) {
        const full = heuristicPlan(prefs);
        const one = full.days.find((d) => d.dayNumber === dayNumber) || full.days[0];
        const merged = {
            ...existingPlan,
            days: existingPlan.days.map((d) => (d.dayNumber === dayNumber
                ? { ...one, dayNumber }
                : d)),
            source: 'heuristic',
        };
        return enrichStopsWithPlaces(merged, prefs);
    }

    try {
        const raw = await chatJson(
            `Replace only day ${dayNumber}. Return JSON {"day":{"dayNumber":${dayNumber},"title":"max 50 chars","theme":"","summary":"2-3 short practical points separated by newlines, max 160 chars total; each <=70 chars","stayArea":"suggested overnight area, max 60 chars","stops":[{"name":"","address":"","startTime":"HH:MM","endTime":"HH:MM","category":"","reason":"max 50 chars","energy":"low|medium|high"}]}}. Use sequential nearby places and say where to stay. Use 2-${PACE_STOPS[prefs.pace] || 3} stops, geographic order, and match constraints. Avoid listed stops.`,
            JSON.stringify({
                destination: prefs.destination,
                days: dayCount(prefs.startDate, prefs.endDate),
                pace: prefs.pace,
                budget: prefs.budget,
                travelerType: prefs.travelerType,
                interests: (prefs.interests || []).slice(0, 8),
                avoid: existingPlan.days.filter((d) => d.dayNumber !== dayNumber).flatMap((d) => d.stops.map((s) => s.name)).slice(0, 30),
            }),
            800,
        );
        markOpenAiSuccess();

        const dayPayload = raw.day || raw;
        const fixed = normalizeDay(dayPayload, dayNumber, prefs);
        const merged = {
            title: existingPlan.title,
            summary: existingPlan.summary,
            days: existingPlan.days.map((d) => (d.dayNumber === dayNumber ? fixed : d)),
            source: 'openai',
        };
        return enrichStopsWithPlaces(merged, prefs);
    } catch (err) {
        console.warn('[explorePlanner] day regen failed:', err.message);
        markOpenAiFailure();
        const full = heuristicPlan(prefs);
        const one = full.days.find((d) => d.dayNumber === dayNumber) || full.days[0];
        const merged = {
            title: existingPlan.title,
            summary: existingPlan.summary,
            days: existingPlan.days.map((d) => (d.dayNumber === dayNumber
                ? { ...one, dayNumber }
                : d)),
            source: 'heuristic',
        };
        return enrichStopsWithPlaces(merged, prefs);
    }
}

export { dayCount };
