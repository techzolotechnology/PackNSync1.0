import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma, regenerateExploreItinerary, generateExploreItinerary, dayCount, getOpenAiPlannerStatus } = vi.hoisted(() => ({
    prisma: {
        explorePlan: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
        explorePlanStop: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
        $transaction: vi.fn(),
    },
    regenerateExploreItinerary: vi.fn(),
    generateExploreItinerary: vi.fn(),
    dayCount: vi.fn((start, end) => Math.round((new Date(end) - new Date(start)) / 86400000) + 1),
    getOpenAiPlannerStatus: vi.fn(() => ({ configured: false, available: false, status: 'unconfigured' })),
}));

vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/explorePlanner.js', () => ({
    dayCount,
    generateExploreItinerary,
    getOpenAiPlannerStatus,
    regenerateExploreItinerary,
}));

import {
    deleteExplorePlan,
    generateExplorePlan,
    getExplorePlan,
    getExplorePlannerMeta,
    regenerateExplorePlan,
    deleteExplorePlanStop,
    saveExplorePlanPreview,
    updateExplorePlan,
    updateExplorePlanStop,
} from './explorePlan.controller.js';

const plan = {
    id: 'plan-1',
    userId: 'user-1',
    destination: 'Gurugram',
    title: 'Weekend plan',
    summary: 'A short trip',
    pace: 'balanced',
    budget: 'mid',
    travelerType: 'friends',
    interests: ['food'],
    notes: null,
    startDate: new Date('2027-01-01T00:00:00Z'),
    endDate: new Date('2027-01-02T00:00:00Z'),
    days: [{ dayNumber: 1, stops: [] }, { dayNumber: 2, stops: [] }],
};

describe('regenerateExplorePlan day validation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.explorePlan.findUnique.mockResolvedValue(plan);
        prisma.$transaction.mockImplementation((callback) => callback({
            explorePlan: { update: vi.fn() },
            explorePlanDay: { deleteMany: vi.fn(), create: vi.fn() },
        }));
    });

    it.each([1.5, 0, 3])('rejects invalid day number %s', async (dayNumber) => {
        await expect(regenerateExplorePlan({
            params: { id: plan.id },
            user: { id: plan.userId },
            body: { dayNumber },
        }, {})).rejects.toMatchObject({ statusCode: 400 });

        expect(regenerateExploreItinerary).not.toHaveBeenCalled();
    });

    it('replaces generated days inside one database transaction', async () => {
        regenerateExploreItinerary.mockResolvedValue({
            title: 'Weekend plan',
            summary: 'A short trip',
            days: [{ dayNumber: 1, title: 'Day 1', stops: [] }],
            source: 'heuristic',
        });
        const res = { json: vi.fn() };

        await regenerateExplorePlan({
            params: { id: plan.id },
            user: { id: plan.userId },
            body: { dayNumber: 1 },
        }, res);

        expect(prisma.$transaction).toHaveBeenCalledOnce();
        expect(res.json).toHaveBeenCalledOnce();
    });

    it.each([
        [[{ dayNumber: 1, stops: [] }]],
        [[{ dayNumber: 2, stops: [] }, { dayNumber: 1, stops: [] }]],
        [[{ dayNumber: 1, stops: [{ name: 'Museum', lat: 120, lng: 77 }] }, { dayNumber: 2, stops: [] }]],
        [[{ dayNumber: 1, stops: [{ name: 'Museum', startTime: '9am' }] }, { dayNumber: 2, stops: [] }]],
    ])('rejects malformed day edits before writing: %o', async (days) => {
        await expect(updateExplorePlan({
            params: { id: plan.id },
            user: { id: plan.userId },
            body: { days },
        }, {})).rejects.toMatchObject({ statusCode: 400 });

        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('saves a valid complete day edit through a transaction', async () => {
        const res = { json: vi.fn() };
        await updateExplorePlan({
            params: { id: plan.id },
            user: { id: plan.userId },
            body: {
                days: [
                    { dayNumber: 1, stops: [{ name: 'Museum', lat: '28.45', lng: '77.02', startTime: '09:00', endTime: '10:00' }] },
                    { dayNumber: 2, stops: [{ name: 'Park', startTime: '10:00' }] },
                ],
            },
        }, res);

        expect(prisma.$transaction).toHaveBeenCalledOnce();
        expect(res.json).toHaveBeenCalledOnce();
    });
});

describe('guest itinerary preview', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        generateExploreItinerary.mockResolvedValue({
            title: 'Gurugram · 2-day friends plan',
            summary: 'Preview itinerary',
            dayCount: 2,
            source: 'heuristic',
            days: [{ dayNumber: 1, title: 'Day 1', stops: [{ sortOrder: 0, name: 'Cafe', lat: null, lng: null }] }],
        });
    });

    it('returns a non-persistent preview without requiring authentication', async () => {
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await generateExplorePlan({
            body: { destination: 'Gurugram', startDate: '2027-01-01', endDate: '2027-01-02' },
        }, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: true,
            data: expect.objectContaining({ id: null, status: 'PREVIEW', destination: 'Gurugram' }),
        }));
        expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('saves a validated guest preview for the signed-in owner', async () => {
        const tx = {
            explorePlan: { create: vi.fn().mockResolvedValue({ id: 'saved-plan' }) },
            explorePlanDay: { deleteMany: vi.fn(), create: vi.fn() },
        };
        prisma.$transaction.mockImplementation((callback) => callback(tx));
        prisma.explorePlan.findUnique.mockResolvedValue({
            ...plan,
            id: 'saved-plan',
            status: 'SAVED',
            days: [
                { dayNumber: 1, stops: [] },
                { dayNumber: 2, stops: [] },
            ],
        });
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };

        await saveExplorePlanPreview({
            user: { id: plan.userId },
            body: {
                destination: 'Gurugram',
                startDate: '2027-01-01',
                endDate: '2027-01-02',
                title: 'My preview',
                summary: 'Two day trip',
                days: [
                    { dayNumber: 1, title: 'Day 1', stops: [{ name: 'Cafe', startTime: '09:00', endTime: '10:00' }] },
                    { dayNumber: 2, title: 'Day 2', stops: [] },
                ],
            },
        }, res);

        expect(tx.explorePlan.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ userId: plan.userId, title: 'My preview', status: 'SAVED' }),
        }));
        expect(tx.explorePlanDay.create).toHaveBeenCalledTimes(2);
        expect(res.status).toHaveBeenCalledWith(201);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            success: true,
            data: expect.objectContaining({ id: 'saved-plan', status: 'SAVED' }),
        }));
    });

    it('rejects a guest preview whose itinerary days do not match the selected dates', async () => {
        const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
        await expect(saveExplorePlanPreview({
            user: { id: plan.userId },
            body: {
                destination: 'Gurugram',
                startDate: '2027-01-01',
                endDate: '2027-01-02',
                title: 'Incomplete preview',
                days: [{ dayNumber: 1, stops: [] }],
            },
        }, res)).rejects.toMatchObject({ statusCode: 400 });

        expect(prisma.$transaction).not.toHaveBeenCalled();
    });
});

describe('planner provider status', () => {
    it('distinguishes a configured provider from one temporarily unavailable', async () => {
        getOpenAiPlannerStatus.mockReturnValue({ configured: true, available: false, status: 'unavailable' });
        const res = { json: vi.fn() };

        await getExplorePlannerMeta({}, res);

        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ openai: true, openaiAvailable: false, openaiStatus: 'unavailable' }),
        }));
    });
});

describe('saved itinerary ownership', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prisma.explorePlan.findUnique.mockResolvedValue(plan);
    });

    it.each([
        ['read', getExplorePlan, {}],
        ['edit', updateExplorePlan, { title: 'Tampered title' }],
        ['delete', deleteExplorePlan, {}],
        ['edit a nested stop', updateExplorePlanStop, { name: 'Tampered stop' }],
        ['delete a nested stop', deleteExplorePlanStop, {}],
    ])('rejects a foreign plan ID on %s before changing data', async (_action, handler, body) => {
        const req = {
            params: { id: plan.id, stopId: 'foreign-plan-stop' },
            user: { id: 'another-user' },
            body,
        };
        const res = { json: vi.fn() };

        await expect(handler(req, res)).rejects.toMatchObject({ statusCode: 403 });

        expect(prisma.explorePlan.update).not.toHaveBeenCalled();
        expect(prisma.explorePlan.delete).not.toHaveBeenCalled();
        expect(prisma.explorePlanStop.findUnique).not.toHaveBeenCalled();
        expect(prisma.explorePlanStop.update).not.toHaveBeenCalled();
        expect(prisma.explorePlanStop.delete).not.toHaveBeenCalled();
        expect(res.json).not.toHaveBeenCalled();
    });
});
