import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/prisma.js', () => ({
  prisma: {
    trip: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn() },
    tripMember: { findMany: vi.fn(), findUnique: vi.fn() },
  },
}));

import { prisma } from '../utils/prisma.js';
import { getTrips, requestToJoin } from './trip.controller.js';
import { tripDiscoveryDates } from '../utils/tripDiscovery.js';

describe('public trip list budget access flags', () => {
  const trips = [
    { id: 'organizer-trip', organizerId: 'viewer', budgetEstimate: 12000 },
    { id: 'approved-trip', organizerId: 'someone-else', budgetEstimate: 12000 },
    { id: 'pending-trip', organizerId: 'someone-else', budgetEstimate: 12000 },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.trip.findMany.mockResolvedValue(trips);
    prisma.trip.count.mockResolvedValue(trips.length);
    prisma.tripMember.findMany.mockResolvedValue([{ tripId: 'approved-trip' }]);
  });

  async function list(user) {
    const res = { json: vi.fn() };
    await getTrips({ query: {}, user }, res);
    return res.json.mock.calls[0][0].data;
  }

  it('exposes only a boolean to organizers and approved members', async () => {
    const result = await list({ id: 'viewer' });
    expect(result.map(trip => trip.canCheckBudget)).toEqual([true, true, false]);
    expect(result.every(trip => typeof trip.canCheckBudget === 'boolean')).toBe(true);
    expect(result[0]).not.toHaveProperty('memberBudgets');
  });

  it('hides access flags from logged-out visitors and does not query membership', async () => {
    const result = await list(undefined);
    expect(result.every(trip => trip.canCheckBudget === false)).toBe(true);
    expect(prisma.tripMember.findMany).not.toHaveBeenCalled();
  });

  it('filters open trips to those ending today or later in the India market', async () => {
    await getTrips({ query: { status: 'OPEN' } }, { json: vi.fn() });
    const endDate = tripDiscoveryDates('upcoming');
    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ isPublic: true, status: 'OPEN', endDate }),
    }));
    expect(prisma.trip.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ isPublic: true, status: 'OPEN', endDate }),
    });
  });

  it('rejects joining an ended trip before checking membership', async () => {
    const indiaToday = tripDiscoveryDates('upcoming').gte;
    prisma.trip.findUnique.mockResolvedValue({
      id: 'expired-trip', organizerId: 'organizer', status: 'OPEN',
      endDate: new Date(indiaToday.getTime() - 24 * 60 * 60 * 1000),
    });

    await expect(requestToJoin({
      params: { id: 'expired-trip' }, body: {}, user: { id: 'traveler' },
    }, { json: vi.fn() })).rejects.toMatchObject({
      statusCode: 400,
      message: 'This trip has already ended.',
    });
    expect(prisma.tripMember.findUnique).not.toHaveBeenCalled();
  });
});
