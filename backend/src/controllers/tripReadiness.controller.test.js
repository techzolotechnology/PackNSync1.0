import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/prisma.js', () => ({
  prisma: { tripBudgetReadiness: { count: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() } },
}));
vi.mock('../utils/tripAccess.js', () => ({ assertTripParticipant: vi.fn() }));

import { prisma } from '../utils/prisma.js';
import { assertTripParticipant } from '../utils/tripAccess.js';
import { createReadinessSummary, getTripBudgetReadiness, saveTripBudgetReadiness } from './tripReadiness.controller.js';

const trip = { id: 'trip-1', budgetEstimate: 12000, members: [{ userId: 'organizer' }, { userId: 'member' }, { userId: 'pending' }] };
const user = { id: 'member', role: 'USER' };
const response = () => ({ set: vi.fn(), json: vi.fn() });

describe('trip budget readiness privacy and access', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    assertTripParticipant.mockResolvedValue(trip);
    prisma.tripBudgetReadiness.count.mockResolvedValueOnce(2).mockResolvedValueOnce(1);
    prisma.tripBudgetReadiness.findUnique.mockResolvedValue({ budgetCeiling: 15000 });
    prisma.tripBudgetReadiness.upsert.mockResolvedValue({});
  });

  it('withholds the group fit count until three approved responses exist', () => {
    const summary = createReadinessSummary({ estimate: 12000, participantCount: 5, responseCount: 2, readyCount: 1, ownBudget: null });
    expect(summary.readyCount).toBeNull();
    expect(summary.remainingResponses).toBe(1);
    expect(summary).not.toHaveProperty('memberBudgets');
  });

  it('returns only aggregate results and the requester’s own ceiling', () => {
    const summary = createReadinessSummary({ estimate: 12000, participantCount: 5, responseCount: 3, readyCount: 2, ownBudget: { budgetCeiling: 15000 } });
    expect(summary.readyCount).toBe(2);
    expect(summary.yourBudgetCeiling).toBe(15000);
    expect(summary.yourBudgetFits).toBe(true);
    expect(summary).not.toHaveProperty('memberBudgets');
  });

  it('protects reads with participant authorization and no-store caching', async () => {
    const res = response();
    await getTripBudgetReadiness({ params: { id: trip.id }, user }, res);
    expect(assertTripParticipant).toHaveBeenCalledWith(trip.id, user);
    expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    expect(res.json.mock.calls[0][0].data).toMatchObject({ yourBudgetCeiling: 15000, readyCount: null });
    expect(prisma.tripBudgetReadiness.count.mock.calls[0][0].where.user.is.memberships.some.status).toBe('APPROVED');
    expect(res.json.mock.calls[0][0].data).not.toHaveProperty('memberBudgets');
  });

  it('returns the group count at the three-response threshold', async () => {
    prisma.tripBudgetReadiness.count.mockReset().mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    const res = response();
    await getTripBudgetReadiness({ params: { id: trip.id }, user }, res);
    expect(res.json.mock.calls[0][0].data).toMatchObject({ responseCount: 3, readyCount: 2, remainingResponses: 0 });
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, 100000001, '12000', null])('rejects invalid ceilings: %s', async budgetCeiling => {
    await expect(saveTripBudgetReadiness({ params: { id: trip.id }, user, body: { budgetCeiling } }, response())).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.tripBudgetReadiness.upsert).not.toHaveBeenCalled();
  });

  it('ignores forged ownership fields, upserts only the caller response, and counts approved members', async () => {
    const res = response();
    await saveTripBudgetReadiness({ params: { id: trip.id }, user, body: { budgetCeiling: 15000, userId: 'victim', tripId: 'other-trip' } }, res);
    expect(prisma.tripBudgetReadiness.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tripId_userId: { tripId: trip.id, userId: user.id } },
      create: { tripId: trip.id, userId: user.id, budgetCeiling: 15000 },
      update: { budgetCeiling: 15000 },
    }));
    expect(prisma.tripBudgetReadiness.count.mock.calls.every(([query]) => query.where.user.is.memberships.some.status === 'APPROVED')).toBe(true);
    expect(res.json.mock.calls[0][0].data.yourBudgetCeiling).toBe(15000);
  });

  it('requires the organizer to add an estimate before saving', async () => {
    assertTripParticipant.mockResolvedValueOnce({ ...trip, budgetEstimate: null });
    await expect(saveTripBudgetReadiness({ params: { id: trip.id }, user, body: { budgetCeiling: 12000 } }, response())).rejects.toMatchObject({ statusCode: 409 });
    expect(prisma.tripBudgetReadiness.upsert).not.toHaveBeenCalled();
  });

  it('does not run readiness queries for trips without a per-person estimate', async () => {
    assertTripParticipant.mockResolvedValueOnce({ ...trip, budgetEstimate: null });
    const res = response();
    await getTripBudgetReadiness({ params: { id: trip.id }, user }, res);
    expect(res.json.mock.calls[0][0].data).toMatchObject({ budgetEstimate: null, yourBudgetCeiling: null, readyCount: null });
    expect(prisma.tripBudgetReadiness.count).not.toHaveBeenCalled();
  });

  it('propagates denial for pending, left, or unrelated users from participant authorization', async () => {
    for (const deniedUser of [{ id: 'pending' }, { id: 'left' }, { id: 'stranger' }]) {
      assertTripParticipant.mockRejectedValueOnce(Object.assign(new Error('Only approved trip participants can access this trip.'), { statusCode: 403 }));
      await expect(getTripBudgetReadiness({ params: { id: trip.id }, user: deniedUser }, response())).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(prisma.tripBudgetReadiness.count).not.toHaveBeenCalled();
  });

  it('does not save a readiness response when participant authorization denies the caller', async () => {
    const pendingUser = { id: 'pending', role: 'USER' };
    assertTripParticipant.mockRejectedValueOnce(Object.assign(new Error('Only approved trip participants can access this trip.'), { statusCode: 403 }));
    await expect(saveTripBudgetReadiness({ params: { id: trip.id }, user: pendingUser, body: { budgetCeiling: 12000 } }, response())).rejects.toMatchObject({ statusCode: 403 });
    expect(prisma.tripBudgetReadiness.upsert).not.toHaveBeenCalled();
    expect(prisma.tripBudgetReadiness.count).not.toHaveBeenCalled();
  });
});
