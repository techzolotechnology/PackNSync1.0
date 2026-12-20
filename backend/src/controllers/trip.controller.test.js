import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prisma } = vi.hoisted(() => ({ prisma: {
    trip: { findMany: vi.fn(), count: vi.fn() },
    tripMember: { findMany: vi.fn() },
} }));
vi.mock('../utils/prisma.js', () => ({ prisma }));

import { getTrips } from './trip.controller.js';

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

  it('treats SQL-shaped search input as a parameterized literal', async () => {
    const payload = "' OR '1'='1'; DROP TABLE users;--";
    await getTrips({ query: { search: payload }, user: undefined }, { json: vi.fn() });
    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [
        { title: { contains: payload, mode: 'insensitive' } },
        { destination: { contains: payload, mode: 'insensitive' } },
      ] }),
    }));
    expect(prisma.trip.count).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ OR: [
        { title: { contains: payload, mode: 'insensitive' } },
        { destination: { contains: payload, mode: 'insensitive' } },
      ] }),
    }));
  });
});
