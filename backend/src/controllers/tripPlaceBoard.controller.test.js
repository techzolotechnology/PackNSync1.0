import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/prisma.js', () => ({ prisma: {
    trip: { findUnique: vi.fn() },
    tripPlaceIdea: { create: vi.fn(), delete: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    tripPlaceIdeaVote: { upsert: vi.fn(), deleteMany: vi.fn() },
    tripPlaceIdeaComment: { create: vi.fn() },
} }));
vi.mock('../utils/tripAccess.js', () => ({
    assertTripParticipant: vi.fn(),
    canViewTrip: vi.fn(),
}));

import { prisma } from '../utils/prisma.js';
import { assertTripParticipant, canViewTrip } from '../utils/tripAccess.js';
import {
    commentOnTripPlaceIdea,
    createTripPlaceIdea,
    deleteTripPlaceIdea,
    listTripPlaceIdeas,
    parsePlaceIdea,
    voteForTripPlaceIdea,
} from './tripPlaceBoard.controller.js';

const trip = { id: 'trip-1', organizerId: 'organizer', startDate: new Date('2027-01-01'), endDate: new Date('2027-01-03') };
const member = { id: 'member-1', role: 'USER', name: 'Member' };
const idea = { id: 'idea-1', tripId: trip.id, authorId: member.id };
const response = () => {
    const res = { set: vi.fn(), status: vi.fn(), json: vi.fn() };
    res.set.mockReturnValue(res);
    res.status.mockReturnValue(res);
    return res;
};

describe('group trip place board', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        assertTripParticipant.mockResolvedValue(trip);
        canViewTrip.mockReturnValue(true);
        prisma.tripPlaceIdea.findMany.mockResolvedValue([]);
    });

    it('validates idea text, day range and coordinate pairs', () => {
        expect(parsePlaceIdea({ title: 'River park', dayNumber: 2, lat: 28.4, lng: 77.1 }, trip)).toMatchObject({ title: 'River park', dayNumber: 2 });
        for (const body of [
            { title: ' ', dayNumber: 1 },
            { title: '<script>alert(1)</script>', dayNumber: 1 },
            { title: 'Too late', dayNumber: 4 },
            { title: 'Bad latitude', dayNumber: 1, lat: 91, lng: 0 },
            { title: 'Only one coordinate', dayNumber: 1, lat: 28 },
        ]) expect(() => parsePlaceIdea(body, trip)).toThrow();
    });

    it('lists public ideas without exposing other voters', async () => {
        prisma.trip.findUnique.mockResolvedValue({ ...trip, isPublic: true, members: [] });
        prisma.tripPlaceIdea.findMany.mockResolvedValue([{
            ...idea,
            author: { id: member.id, name: 'Member', avatarUrl: null },
            _count: { votes: 3 }, votes: [], comments: [],
        }]);
        const res = response();

        await listTripPlaceIdeas({ params: { id: trip.id }, user: null }, res);

        expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
        expect(res.json.mock.calls[0][0].data[0]).toMatchObject({ voteCount: 3, myVote: false });
        expect(res.json.mock.calls[0][0].data[0]).not.toHaveProperty('votes');
    });

    it('creates suggestions only after participant authorization and broadcasts to the trip room', async () => {
        const io = { to: vi.fn(() => ({ emit: vi.fn() })) };
        const res = response();
        await createTripPlaceIdea({
            params: { id: trip.id }, user: member,
            body: { title: 'Botanical Garden', location: 'Dehradun', description: 'Calm morning stop', dayNumber: 2, lat: 30.3, lng: 78.0 },
            app: { get: vi.fn(() => io) },
        }, res);

        expect(assertTripParticipant).toHaveBeenCalledWith(trip.id, member);
        expect(prisma.tripPlaceIdea.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tripId: trip.id, authorId: member.id, title: 'Botanical Garden', dayNumber: 2 }) });
        expect(io.to).toHaveBeenCalledWith(`trip:${trip.id}`);
        expect(res.status).toHaveBeenCalledWith(201);
    });

    it('upserts a yes vote and deletes a withdrawn vote', async () => {
        prisma.tripPlaceIdea.findFirst.mockResolvedValue(idea);
        const req = { params: { id: trip.id, ideaId: idea.id }, user: member, app: { get: vi.fn(() => null) } };

        await voteForTripPlaceIdea({ ...req, body: { vote: true } }, response());
        expect(prisma.tripPlaceIdeaVote.upsert).toHaveBeenCalledWith(expect.objectContaining({
            where: { ideaId_userId: { ideaId: idea.id, userId: member.id } },
        }));

        await voteForTripPlaceIdea({ ...req, body: { vote: false } }, response());
        expect(prisma.tripPlaceIdeaVote.deleteMany).toHaveBeenCalledWith({ where: { ideaId: idea.id, userId: member.id } });
    });

    it('rejects a vote when the idea ID belongs to a different trip URL', async () => {
        prisma.tripPlaceIdea.findFirst.mockResolvedValue(null);

        await expect(voteForTripPlaceIdea({
            params: { id: trip.id, ideaId: 'idea-from-another-trip' },
            user: member,
            body: { vote: true },
        }, response())).rejects.toMatchObject({ statusCode: 404 });

        expect(prisma.tripPlaceIdea.findFirst).toHaveBeenCalledWith({ where: { id: 'idea-from-another-trip', tripId: trip.id } });
        expect(prisma.tripPlaceIdeaVote.upsert).not.toHaveBeenCalled();
    });

    it('requires a trip participant and plain text before adding a comment', async () => {
        prisma.tripPlaceIdea.findFirst.mockResolvedValue(idea);
        prisma.tripPlaceIdeaComment.create.mockResolvedValue({ id: 'comment-1', body: 'Looks great.' });
        const req = { params: { id: trip.id, ideaId: idea.id }, user: member, body: { body: 'Looks great.' }, app: { get: vi.fn(() => null) } };
        const res = response();

        await commentOnTripPlaceIdea(req, res);
        expect(prisma.tripPlaceIdeaComment.create).toHaveBeenCalledWith(expect.objectContaining({ data: { ideaId: idea.id, authorId: member.id, body: 'Looks great.' } }));
        await expect(commentOnTripPlaceIdea({ ...req, body: { body: '<img src=x onerror=alert(1)>' } }, response())).rejects.toMatchObject({ statusCode: 400 });
    });

    it('prevents unrelated users deleting an idea', async () => {
        prisma.tripPlaceIdea.findFirst.mockResolvedValue({ ...idea, trip: { organizerId: 'someone-else' } });
        await expect(deleteTripPlaceIdea({ params: { id: trip.id, ideaId: idea.id }, user: { id: 'stranger', role: 'USER' } }, response()))
            .rejects.toMatchObject({ statusCode: 403 });
        expect(prisma.tripPlaceIdea.delete).not.toHaveBeenCalled();
    });
});
