import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import {
    dayCount,
    generateExploreItinerary,
    getOpenAiPlannerStatus,
    regenerateExploreItinerary,
} from '../utils/explorePlanner.js';
import { isGooglePlacesConfigured } from '../utils/exploreGooglePlaces.js';

const PACES = new Set(['relaxed', 'balanced', 'packed']);
const BUDGETS = new Set(['budget', 'mid', 'luxury']);
const TRAVELERS = new Set(['solo', 'couple', 'family', 'friends', 'work', 'backpacker']);
const MAX_STOPS_PER_DAY = 6;

const planInclude = {
    days: {
        orderBy: { dayNumber: 'asc' },
        include: {
            stops: { orderBy: { sortOrder: 'asc' } },
        },
    },
};

function parsePrefs(body = {}) {
    const destination = String(body.destination || '').trim();
    const startDate = body.startDate;
    const endDate = body.endDate;
    const pace = String(body.pace || 'balanced').toLowerCase();
    const budget = String(body.budget || 'mid').toLowerCase();
    const travelerType = String(body.travelerType || 'solo').toLowerCase();
    const interests = Array.isArray(body.interests)
        ? body.interests.map((i) => String(i).trim().slice(0, 60)).filter(Boolean).slice(0, 12)
        : String(body.interests || '')
            .split(',')
            .map((i) => i.trim().slice(0, 60))
            .filter(Boolean)
            .slice(0, 12);
    const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;

    if (!destination) throw new AppError('Destination is required.', 400);
    if (destination.length > 120) throw new AppError('Destination must be 120 characters or fewer.', 400);
    if (!startDate || !endDate) throw new AppError('Start and end dates are required.', 400);

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        throw new AppError('Invalid dates.', 400);
    }
    if (end < start) throw new AppError('End date must be on or after start date.', 400);
    if (dayCount(start, end) > 14) throw new AppError('Plans are limited to 14 days.', 400);
    if (!PACES.has(pace)) throw new AppError('Pace must be relaxed, balanced, or packed.', 400);
    if (!BUDGETS.has(budget)) throw new AppError('Budget must be budget, mid, or luxury.', 400);
    if (!TRAVELERS.has(travelerType)) {
        throw new AppError('Traveler type is invalid.', 400);
    }

    return {
        destination,
        startDate: start,
        endDate: end,
        pace,
        budget,
        travelerType,
        interests,
        notes,
    };
}

function normalizePlanStop(stop, index) {
    if (!stop || typeof stop !== 'object' || Array.isArray(stop)) {
        throw new AppError('Each itinerary stop must be an object.', 400);
    }
    const name = String(stop.name || '').trim().slice(0, 120);
    if (!name) throw new AppError('Stop name cannot be empty.', 400);

    const lat = stop.lat == null || stop.lat === '' ? null : Number(stop.lat);
    const lng = stop.lng == null || stop.lng === '' ? null : Number(stop.lng);
    if ((lat == null) !== (lng == null)
        || (lat != null && (!Number.isFinite(lat) || Math.abs(lat) > 90))
        || (lng != null && (!Number.isFinite(lng) || Math.abs(lng) > 180))) {
        throw new AppError('Stop coordinates must be a valid latitude/longitude pair.', 400);
    }

    const parseTime = (value, label) => {
        if (value == null || value === '') return null;
        const time = String(value).trim();
        const match = /^(\d{2}):(\d{2})$/.exec(time);
        if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
            throw new AppError(`${label} must use 24-hour HH:MM format.`, 400);
        }
        return time;
    };
    const startTime = parseTime(stop.startTime, 'Start time');
    const endTime = parseTime(stop.endTime, 'End time');
    if (startTime && endTime && endTime <= startTime) {
        throw new AppError('End time must be later than start time.', 400);
    }

    const sortOrder = stop.sortOrder == null ? index : Number(stop.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder >= MAX_STOPS_PER_DAY) {
        throw new AppError(`Stop order must be a whole number from 0 to ${MAX_STOPS_PER_DAY - 1}.`, 400);
    }
    if (stop.energy != null && !['low', 'medium', 'high'].includes(String(stop.energy))) {
        throw new AppError('Stop energy must be low, medium, or high.', 400);
    }

    const text = (value, max) => value == null || value === '' ? null : String(value).trim().slice(0, max) || null;
    return {
        sortOrder,
        name,
        address: text(stop.address, 240),
        lat,
        lng,
        startTime,
        endTime,
        category: text(stop.category, 40),
        reason: text(stop.reason, 220),
        energy: stop.energy || null,
        notes: text(stop.notes, 240),
    };
}

function normalizePlanDays(days, startDate, endDate) {
    if (!Array.isArray(days)) throw new AppError('Itinerary days are required.', 400);
    const requiredDays = dayCount(startDate, endDate);
    if (days.length !== requiredDays) {
        throw new AppError(`This trip needs exactly ${requiredDays} itinerary days.`, 400);
    }
    return days.map((day, index) => {
        if (!day || typeof day !== 'object' || Array.isArray(day)) {
            throw new AppError('Each itinerary day must be an object.', 400);
        }
        const dayNumber = Number(day.dayNumber ?? index + 1);
        if (dayNumber !== index + 1) {
            throw new AppError('Itinerary days must be numbered sequentially from 1.', 400);
        }
        if (!Array.isArray(day.stops) || day.stops.length > MAX_STOPS_PER_DAY) {
            throw new AppError(`Each day must have at most ${MAX_STOPS_PER_DAY} stops.`, 400);
        }
        const stops = day.stops.map((stop, stopIndex) => normalizePlanStop(stop, stopIndex));
        if (new Set(stops.map((stop) => stop.sortOrder)).size !== stops.length) {
            throw new AppError('Stop order values must be unique within each day.', 400);
        }
        const title = String(day.title || '').trim().slice(0, 120);
        return {
            dayNumber,
            title: title || `Day ${index + 1}`,
            theme: day.theme ? String(day.theme).trim().slice(0, 80) : null,
            summary: day.summary ? String(day.summary).trim().slice(0, 160) : null,
            stayArea: day.stayArea ? String(day.stayArea).trim().slice(0, 80) : null,
            stops,
        };
    });
}

async function replacePlanDays(planId, days, db = prisma) {
    await db.explorePlanDay.deleteMany({ where: { planId } });
    for (const day of days) {
        await db.explorePlanDay.create({
            data: {
                planId,
                dayNumber: day.dayNumber,
                title: day.title,
                theme: day.theme || null,
                summary: day.summary || null,
                stayArea: day.stayArea || null,
                stops: {
                    create: (day.stops || []).map((s, idx) => ({
                        sortOrder: s.sortOrder ?? idx,
                        name: s.name,
                        address: s.address || null,
                        lat: s.lat ?? null,
                        lng: s.lng ?? null,
                        startTime: s.startTime || null,
                        endTime: s.endTime || null,
                        category: s.category || null,
                        reason: s.reason || null,
                        energy: s.energy || null,
                        notes: s.notes || null,
                    })),
                },
            },
        });
    }
}

async function getOwnedPlan(planId, userId) {
    const plan = await prisma.explorePlan.findUnique({
        where: { id: planId },
        include: planInclude,
    });
    if (!plan) throw new AppError('Plan not found.', 404);
    if (plan.userId !== userId) throw new AppError('Not allowed to access this plan.', 403);
    return plan;
}

function serializePlan(plan, extra = {}) {
    return {
        ...plan,
        ...extra,
        mapPlaces: (plan.days || []).flatMap((d) =>
            (d.stops || [])
                .filter((s) => s.lat != null && s.lng != null)
                .map((s) => ({
                    id: s.id,
                    name: s.name,
                    address: s.address,
                    lat: s.lat,
                    lng: s.lng,
                    dayNumber: d.dayNumber,
                    startTime: s.startTime,
                    reason: s.reason,
                }))),
    };
}

// POST /api/explore/plans/generate
export const generateExplorePlan = async (req, res) => {
    const prefs = parsePrefs(req.body);
    const generated = await generateExploreItinerary({
        ...prefs,
        startDate: prefs.startDate.toISOString().slice(0, 10),
        endDate: prefs.endDate.toISOString().slice(0, 10),
    });

    if (!req.user) {
        return res.status(200).json({
            success: true,
            data: {
                ...generated,
                id: null,
                status: 'PREVIEW',
                destination: prefs.destination,
                startDate: prefs.startDate,
                endDate: prefs.endDate,
                pace: prefs.pace,
                budget: prefs.budget,
                travelerType: prefs.travelerType,
                interests: prefs.interests,
                notes: prefs.notes,
                days: generated.days.map((day) => ({ ...day, stops: day.stops.map((stop) => ({ ...stop, id: null })) })),
                mapPlaces: generated.days.flatMap((day) => day.stops
                    .filter((stop) => stop.lat != null && stop.lng != null)
                    .map((stop, index) => ({
                        id: `preview-${day.dayNumber}-${index}`,
                        name: stop.name,
                        address: stop.address,
                        lat: stop.lat,
                        lng: stop.lng,
                        dayNumber: day.dayNumber,
                        startTime: stop.startTime,
                        reason: stop.reason,
                    }))),
            },
            message: `Previewed a ${generated.dayCount}-day plan for ${prefs.destination}. Sign in to edit and save it.`,
        });
    }

    const plan = await prisma.$transaction(async (tx) => {
        const created = await tx.explorePlan.create({
            data: {
                userId: req.user.id,
                title: generated.title,
                destination: prefs.destination,
                startDate: prefs.startDate,
                endDate: prefs.endDate,
                pace: prefs.pace,
                budget: prefs.budget,
                travelerType: prefs.travelerType,
                interests: prefs.interests,
                notes: prefs.notes,
                summary: generated.summary,
                status: 'DRAFT',
            },
        });
        await replacePlanDays(created.id, generated.days, tx);
        return created;
    });
    const full = await getOwnedPlan(plan.id, req.user.id);

    res.status(201).json({
        success: true,
        data: serializePlan(full, { source: generated.source }),
        message: `Created a ${generated.dayCount}-day plan for ${prefs.destination}.`,
    });
};

// POST /api/explore/plans/save-preview — persist a guest preview after sign-in
export const saveExplorePlanPreview = async (req, res) => {
    const prefs = parsePrefs(req.body);
    const title = String(req.body.title || '').trim().slice(0, 140);
    if (!title) throw new AppError('Plan title is required.', 400);
    const summary = req.body.summary == null ? null : String(req.body.summary).trim().slice(0, 400);
    const days = normalizePlanDays(req.body.days, prefs.startDate, prefs.endDate);

    const plan = await prisma.$transaction(async (tx) => {
        const created = await tx.explorePlan.create({
            data: {
                userId: req.user.id,
                title,
                destination: prefs.destination,
                startDate: prefs.startDate,
                endDate: prefs.endDate,
                pace: prefs.pace,
                budget: prefs.budget,
                travelerType: prefs.travelerType,
                interests: prefs.interests,
                notes: prefs.notes,
                summary,
                status: 'SAVED',
            },
        });
        await replacePlanDays(created.id, days, tx);
        return created;
    });
    const full = await getOwnedPlan(plan.id, req.user.id);

    res.status(201).json({
        success: true,
        data: serializePlan(full, { source: 'guest-preview' }),
        message: 'Plan saved.',
    });
};

// GET /api/explore/plans
export const listExplorePlans = async (req, res) => {
    const plans = await prisma.explorePlan.findMany({
        where: { userId: req.user.id },
        include: {
            days: {
                orderBy: { dayNumber: 'asc' },
                include: { _count: { select: { stops: true } } },
            },
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
    });

    res.json({
        success: true,
        data: plans.map((p) => ({
            id: p.id,
            title: p.title,
            destination: p.destination,
            startDate: p.startDate,
            endDate: p.endDate,
            pace: p.pace,
            budget: p.budget,
            travelerType: p.travelerType,
            status: p.status,
            summary: p.summary,
            dayCount: p.days.length,
            stopCount: p.days.reduce((n, d) => n + (d._count?.stops || 0), 0),
            updatedAt: p.updatedAt,
        })),
    });
};

// GET /api/explore/plans/:id
export const getExplorePlan = async (req, res) => {
    const plan = await getOwnedPlan(req.params.id, req.user.id);
    res.json({ success: true, data: serializePlan(plan) });
};

// PUT /api/explore/plans/:id — edit title/notes/status/days
export const updateExplorePlan = async (req, res) => {
    const existing = await getOwnedPlan(req.params.id, req.user.id);
    const {
        title, notes, summary, status, days, interests,
    } = req.body || {};

    const data = {};
    if (title != null) data.title = String(title).trim().slice(0, 140) || existing.title;
    if (notes !== undefined) data.notes = notes ? String(notes).trim().slice(0, 500) : null;
    if (summary !== undefined) data.summary = summary ? String(summary).trim().slice(0, 400) : null;
    if (interests !== undefined) {
        data.interests = Array.isArray(interests)
            ? interests.map((i) => String(i).trim().slice(0, 60)).filter(Boolean).slice(0, 12)
            : existing.interests;
    }
    if (status != null) {
        const s = String(status).toUpperCase();
        if (s !== 'DRAFT' && s !== 'SAVED') throw new AppError('Status must be DRAFT or SAVED.', 400);
        data.status = s;
    }

    const normalized = Array.isArray(days)
        ? normalizePlanDays(days, existing.startDate, existing.endDate)
        : null;
    await prisma.$transaction(async (tx) => {
        await tx.explorePlan.update({ where: { id: existing.id }, data });
        if (normalized) await replacePlanDays(existing.id, normalized, tx);
    });

    const full = await getOwnedPlan(existing.id, req.user.id);
    res.json({ success: true, data: serializePlan(full), message: 'Plan updated.' });
};

// POST /api/explore/plans/:id/regenerate
export const regenerateExplorePlan = async (req, res) => {
    const existing = await getOwnedPlan(req.params.id, req.user.id);
    const dayNumber = req.body?.dayNumber != null ? Number(req.body.dayNumber) : null;
    if (dayNumber != null && (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > existing.days.length)) {
        throw new AppError(`dayNumber must be a whole number from 1 to ${existing.days.length}.`, 400);
    }

    const prefs = {
        destination: existing.destination,
        startDate: existing.startDate.toISOString().slice(0, 10),
        endDate: existing.endDate.toISOString().slice(0, 10),
        pace: existing.pace,
        budget: existing.budget,
        travelerType: existing.travelerType,
        interests: existing.interests,
        notes: existing.notes,
    };

    const generated = await regenerateExploreItinerary(
        prefs,
        {
            title: existing.title,
            summary: existing.summary,
            days: existing.days.map((d) => ({
                dayNumber: d.dayNumber,
                title: d.title,
                theme: d.theme,
                summary: d.summary,
                stayArea: d.stayArea,
                stops: d.stops,
            })),
        },
        dayNumber,
    );

    await prisma.$transaction(async (tx) => {
        await tx.explorePlan.update({
            where: { id: existing.id },
            data: {
                title: generated.title || existing.title,
                summary: generated.summary || existing.summary,
            },
        });
        await replacePlanDays(existing.id, generated.days, tx);
    });

    const full = await getOwnedPlan(existing.id, req.user.id);
    res.json({
        success: true,
        data: serializePlan(full, { source: generated.source }),
        message: dayNumber ? `Day ${dayNumber} regenerated.` : 'Full plan regenerated.',
    });
};

// POST /api/explore/plans/:id/save
export const saveExplorePlan = async (req, res) => {
    await getOwnedPlan(req.params.id, req.user.id);
    const plan = await prisma.explorePlan.update({
        where: { id: req.params.id },
        data: { status: 'SAVED' },
        include: planInclude,
    });
    res.json({ success: true, data: serializePlan(plan), message: 'Plan saved.' });
};

// DELETE /api/explore/plans/:id
export const deleteExplorePlan = async (req, res) => {
    await getOwnedPlan(req.params.id, req.user.id);
    await prisma.explorePlan.delete({ where: { id: req.params.id } });
    res.json({ success: true, message: 'Plan deleted.' });
};

// PATCH /api/explore/plans/:id/stops/:stopId
export const updateExplorePlanStop = async (req, res) => {
    const { id: planId, stopId } = req.params;
    await getOwnedPlan(planId, req.user.id);

    const stop = await prisma.explorePlanStop.findUnique({
        where: { id: stopId },
        include: { day: { select: { planId: true } } },
    });
    if (!stop || stop.day.planId !== planId) throw new AppError('Stop not found.', 404);

    const allowed = ['name', 'address', 'lat', 'lng', 'startTime', 'endTime', 'category', 'reason', 'energy', 'notes', 'sortOrder'];
    if (!Object.keys(req.body || {}).some((key) => allowed.includes(key))) {
        throw new AppError('Provide at least one stop field to update.', 400);
    }
    const updated = normalizePlanStop({ ...stop, ...(req.body || {}) }, stop.sortOrder);
    const data = Object.fromEntries(allowed
        .filter((key) => req.body?.[key] !== undefined)
        .map((key) => [key, updated[key]]));

    await prisma.explorePlanStop.update({ where: { id: stopId }, data });
    const full = await getOwnedPlan(planId, req.user.id);
    res.json({ success: true, data: serializePlan(full), message: 'Stop updated.' });
};

export const deleteExplorePlanStop = async (req, res) => {
    const { id: planId, stopId } = req.params;
    await getOwnedPlan(planId, req.user.id);
    const stop = await prisma.explorePlanStop.findUnique({
        where: { id: stopId },
        include: { day: { select: { planId: true } } },
    });
    if (!stop || stop.day.planId !== planId) throw new AppError('Stop not found.', 404);
    await prisma.explorePlanStop.delete({ where: { id: stopId } });
    const full = await getOwnedPlan(planId, req.user.id);
    res.json({ success: true, data: serializePlan(full), message: 'Stop removed.' });
};

export const getExplorePlannerMeta = async (_req, res) => {
    const openAi = getOpenAiPlannerStatus();
    res.json({
        success: true,
        data: {
            openai: openAi.configured,
            openaiAvailable: openAi.available,
            openaiStatus: openAi.status,
            googlePlaces: isGooglePlacesConfigured(),
            paces: [...PACES],
            budgets: [...BUDGETS],
            travelerTypes: [...TRAVELERS],
            interestSuggestions: [
                'food', 'coffee', 'nightlife', 'temples', 'nature', 'shopping',
                'beaches', 'history', 'photography', 'adventure', 'wellness',
            ],
            maxDays: 14,
        },
    });
};
