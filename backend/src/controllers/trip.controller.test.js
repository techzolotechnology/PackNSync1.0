import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/prisma.js', () => ({
  prisma: {
    trip: { findMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn() },
    tripMember: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn() },
    message: { findMany: vi.fn() },
  },
}));
vi.mock('../utils/verificationHelpers.js', () => ({
  getUserVerificationState: vi.fn(async () => ({ isFullyVerified: false })),
  assertFullyVerified: vi.fn(),
}));
vi.mock('../utils/tripInvites.js', () => ({
  appShareTripUrl: vi.fn(() => 'https://go.example.test/trip'),
  isValidTripInvite: vi.fn(async () => false),
  shareTripUrl: vi.fn(() => 'https://example.test/trip'),
}));

import { prisma } from '../utils/prisma.js';
import { createAnnouncement, createTrip, getMyOrganizedTrips, getTripById, getTripMessages, getTrips, requestToJoin, updateTrip } from './trip.controller.js';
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

  it('keeps SQL-style search text as a literal Prisma filter value', async () => {
    const search = "' OR 1=1 --";
    const res = { json: vi.fn() };
    await getTrips({ query: { search } }, res);

    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        isPublic: true,
        OR: [
          { title: { contains: search, mode: 'insensitive' } },
          { destination: { contains: search, mode: 'insensitive' } },
        ],
      },
    }));
  });

  it('rejects oversized and malformed list inputs before querying Prisma', async () => {
    for (const query of [
      { limit: '1000000' }, { page: '0' }, { page: ['1', '2'] },
      { search: 'x'.repeat(121) }, { destination: ['Goa'] }, { status: 'NOT_A_STATUS' },
      { schedule: 'all', limit: '12' },
    ]) {
      await expect(getTrips({ query }, { json: vi.fn() })).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(prisma.trip.findMany).not.toHaveBeenCalled();
  });

  it('rejects oversized private-list pagination before querying Prisma', async () => {
    await expect(getMyOrganizedTrips(
      { query: { limit: '51' }, user: { id: 'viewer' } },
      { json: vi.fn() },
    )).rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.trip.findMany).not.toHaveBeenCalled();
  });

  it('applies bounded pagination to public trip lists', async () => {
    const res = { json: vi.fn() };
    await getTrips({ query: { page: '3', limit: '50' } }, res);
    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 100, take: 50 }));
    expect(res.json.mock.calls[0][0].pagination).toMatchObject({ page: 3, limit: 50 });
  });

  it('filters open public trips to those ending today or later in the India market', async () => {
    await getTrips({ query: { status: 'OPEN' } }, { json: vi.fn() });
    const expectedEndDate = tripDiscoveryDates('upcoming');
    expect(prisma.trip.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ isPublic: true, status: 'OPEN', endDate: expectedEndDate }),
    }));
    expect(prisma.trip.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ isPublic: true, status: 'OPEN', endDate: expectedEndDate }),
    });
  });
});

describe('joining trips', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects a trip that ended before today before checking membership or creating a request', async () => {
    const today = tripDiscoveryDates('upcoming').gte;
    prisma.trip.findUnique.mockResolvedValue({
      id: 'expired-trip', organizerId: 'organizer', status: 'OPEN',
      endDate: new Date(today.getTime() - 24 * 60 * 60 * 1000),
    });

    await expect(requestToJoin({
      params: { id: 'expired-trip' }, body: {}, user: { id: 'traveler' }, app: { get: vi.fn() },
    }, { json: vi.fn() })).rejects.toMatchObject({ statusCode: 400, message: 'This trip has already ended.' });

    expect(prisma.tripMember.findUnique).not.toHaveBeenCalled();
    expect(prisma.tripMember.create).not.toHaveBeenCalled();
  });
});

describe('trip detail membership privacy', () => {
  const trip = {
    id: 'trip-1', isPublic: true, organizerId: 'organizer',
    organizer: { id: 'organizer', name: 'Organizer' },
    members: [
      { userId: 'organizer', status: 'APPROVED', user: { id: 'organizer', name: 'Organizer' } },
      { userId: 'member', status: 'APPROVED', user: { id: 'member', name: 'Member' } },
      { userId: 'pending-a', status: 'PENDING', user: { id: 'pending-a', name: 'Pending A' } },
      { userId: 'pending-b', status: 'PENDING', user: { id: 'pending-b', name: 'Pending B' } },
      { userId: 'declined', status: 'REJECTED', user: { id: 'declined', name: 'Declined' } },
    ],
    itineraryItems: [], announcements: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.trip.findUnique.mockResolvedValue(trip);
  });

  async function read(user, source = trip, query = {}) {
    prisma.trip.findUnique.mockResolvedValue(source);
    const res = { json: vi.fn() };
    await getTripById({ params: { id: source.id }, query, user }, res);
    return res.json.mock.calls[0][0].data;
  }

  it('shows only approved members to a logged-out public visitor', async () => {
    const result = await read(undefined);
    expect(result.members.map(({ status }) => status)).toEqual(['APPROVED', 'APPROVED']);
    expect(result.members.some(({ userId }) => userId.startsWith('pending'))).toBe(false);
  });

  it('shows approved members and only the viewer’s own pending request to a non-organizer', async () => {
    const result = await read({ id: 'pending-a', role: 'USER' });
    expect(result.members.map(({ userId, status }) => [userId, status])).toEqual([
      ['organizer', 'APPROVED'], ['member', 'APPROVED'], ['pending-a', 'PENDING'],
    ]);
  });

  it('keeps all membership states visible to the organizer and admin reviewer', async () => {
    const organizer = await read({ id: 'organizer', role: 'USER' });
    expect(organizer.members).toHaveLength(5);
    const admin = await read({ id: 'moderator', role: 'ADMIN' });
    expect(admin.members).toHaveLength(5);
  });

  it('shows only approved members to an invited visitor of a private trip', async () => {
    const privateTrip = { ...trip, isPublic: false };
    const { isValidTripInvite } = await import('../utils/tripInvites.js');
    isValidTripInvite.mockResolvedValueOnce(true);
    const result = await read({ id: 'invitee', role: 'USER' }, privateTrip, { invite: 'valid-code' });
    expect(result.members.map(({ userId }) => userId)).toEqual(['organizer', 'member']);
  });
});

describe('trip announcement input limits', () => {
  beforeEach(() => vi.clearAllMocks());

  const invoke = (body) => createAnnouncement(
    { params: { id: 'trip-id' }, body, user: { id: 'organizer', role: 'USER' } },
    { status: vi.fn().mockReturnThis(), json: vi.fn() },
  );

  it('rejects non-text or oversized announcement fields before loading a trip', async () => {
    for (const body of [
      { title: ['hello'], content: 'valid' },
      { title: 'valid', content: { text: 'hello' } },
      { title: 'x'.repeat(121), content: 'valid' },
      { title: 'valid', content: 'x'.repeat(5001) },
    ]) {
      await expect(invoke(body)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(prisma.trip.findUnique).not.toHaveBeenCalled();
  });

  it('requires pinned state to be a boolean instead of coercing client strings', async () => {
    await expect(invoke({ title: 'Update', content: 'Meet at the station.', isPinned: 'false' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect(prisma.trip.findUnique).not.toHaveBeenCalled();
  });
});

describe('trip write input validation', () => {
  beforeEach(() => vi.clearAllMocks());

  it('rejects malformed create fields before writing a trip', async () => {
    const valid = {
      title: 'Group trip', destination: 'Dehradun', startDate: '2027-01-10', endDate: '2027-01-12',
      maxParticipants: 6, budgetEstimate: 12000, isPublic: false,
    };
    for (const body of [
      { ...valid, isPublic: 'false' },
      { ...valid, maxParticipants: 51 },
      { ...valid, budgetEstimate: 'Infinity' },
      { ...valid, description: { html: '<script>' } },
      { ...valid, endDate: 'not-a-date' },
    ]) {
      await expect(createTrip({ body, user: { id: 'organizer' } }, { status: vi.fn().mockReturnThis(), json: vi.fn() }))
        .rejects.toMatchObject({ statusCode: 400 });
    }
    expect(prisma.trip.create).not.toHaveBeenCalled();
  });

  it('rejects string visibility and non-finite budgets on updates before writing', async () => {
    prisma.trip.findUnique.mockResolvedValue({
      id: 'trip-id', organizerId: 'organizer', title: 'Group trip', description: null, destination: 'Dehradun',
      startDate: new Date('2027-01-10'), endDate: new Date('2027-01-12'), maxParticipants: 6,
      budgetEstimate: 12000, status: 'OPEN', isPublic: false, coverImageUrl: null, members: [{ userId: 'organizer' }],
    });
    const res = { json: vi.fn() };
    for (const body of [{ isPublic: 'false' }, { budgetEstimate: 'Infinity' }, { maxParticipants: 51 }]) {
      await expect(updateTrip({ params: { id: 'trip-id' }, body, user: { id: 'organizer', role: 'USER' }, app: { get: vi.fn() } }, res))
        .rejects.toMatchObject({ statusCode: 400 });
    }
    expect(prisma.trip.update).not.toHaveBeenCalled();
  });
});

describe('trip chat access and pagination', () => {
  beforeEach(() => vi.clearAllMocks());

  const read = (user, limit, members = []) => getTripMessages(
    { params: { id: 'trip-id' }, query: limit === undefined ? {} : { limit }, user },
    { json: vi.fn() },
  );

  it('blocks outsiders and pending members before loading chat messages', async () => {
    prisma.trip.findUnique.mockResolvedValue({ id: 'trip-id', organizerId: 'organizer', members: [] });
    await expect(read({ id: 'outsider', role: 'USER' })).rejects.toMatchObject({ statusCode: 403 });
    await expect(read({ id: 'pending', role: 'USER' })).rejects.toMatchObject({ statusCode: 403 });
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });

  it('allows an approved member and bounds the chat history query', async () => {
    prisma.trip.findUnique.mockResolvedValue({ id: 'trip-id', organizerId: 'organizer', members: [{ id: 'member-row' }] });
    prisma.message.findMany.mockResolvedValue([]);
    await read({ id: 'member', role: 'USER' }, '999');
    expect(prisma.trip.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'trip-id' },
      select: expect.objectContaining({ members: { where: { userId: 'member', status: 'APPROVED' }, select: { id: true }, take: 1 } }),
    }));
    expect(prisma.message.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 200 }));
  });

  it('rejects negative, repeated and non-numeric limits before querying messages', async () => {
    prisma.trip.findUnique.mockResolvedValue({ id: 'trip-id', organizerId: 'organizer', members: [{ id: 'member-row' }] });
    for (const limit of ['-1', ['10', '20'], 'lots']) {
      await expect(read({ id: 'member', role: 'USER' }, limit)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(prisma.message.findMany).not.toHaveBeenCalled();
  });
});
