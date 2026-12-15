import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma, regenerateExploreItinerary, dayCount } = vi.hoisted(() => ({
    prisma: { explorePlan: { findUnique: vi.fn() }, $transaction: vi.fn() },
    regenerateExploreItinerary: vi.fn(),
    dayCount: vi.fn((start, end) => Math.round((new Date(end) - new Date(start)) / 86400000) + 1),
}));

vi.mock('../utils/prisma.js', () => ({ prisma }));
vi.mock('../utils/explorePlanner.js', () => ({
    dayCount,
    generateExploreItinerary: vi.fn(),
    regenerateExploreItinerary,
}));
vi.mock('../utils/exploreLlm.js', () => ({ isOpenAiConfigured: vi.fn(() => false) }));

import { regenerateExplorePlan, updateExplorePlan } from './explorePlan.controller.js';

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
