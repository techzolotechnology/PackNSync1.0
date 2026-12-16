import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { assertTripParticipant, canViewTrip } from '../utils/tripAccess.js';

const cleanText = (value, label, max, { required = false } = {}) => {
    if (value == null && !required) return null;
    if (typeof value !== 'string') throw new AppError(`${label} must be text.`, 400);
    const text = value.trim();
    if ((required && !text) || text.length > max) {
        throw new AppError(`${label} must be ${required ? 'provided and ' : ''}no more than ${max} characters.`, 400);
    }
    if (/<\/?[a-z][^>]*>/i.test(text)) throw new AppError(`${label} cannot contain HTML tags.`, 400);
    return text || null;
};

export function parsePlaceIdea(body = {}, trip) {
    const title = cleanText(body.title, 'Place name', 120, { required: true });
    const location = cleanText(body.location, 'Location', 240);
    const description = cleanText(body.description, 'Description', 500);
    const dayNumber = Number(body.dayNumber);
    const tripDays = Math.max(1, Math.ceil((new Date(trip.endDate) - new Date(trip.startDate)) / 86_400_000) + 1);
    if (!Number.isInteger(dayNumber) || dayNumber < 1 || dayNumber > tripDays) {
        throw new AppError(`Day must be from 1 to ${tripDays}.`, 400);
    }

    const parseCoordinate = (value, max) => {
        if (value == null || value === '') return null;
        const number = Number(value);
        if (!Number.isFinite(number) || Math.abs(number) > max) throw new AppError('Place coordinates are invalid.', 400);
        return number;
    };
    const lat = parseCoordinate(body.lat, 90);
    const lng = parseCoordinate(body.lng, 180);
    if ((lat == null) !== (lng == null)) throw new AppError('Provide both map coordinates or neither.', 400);
    return { title, location, description, dayNumber, lat, lng };
}

const includeIdea = (userId) => ({
    author: { select: { id: true, name: true, avatarUrl: true } },
    _count: { select: { votes: true } },
    votes: { where: { userId: userId || '__anonymous__' }, select: { userId: true } },
    comments: {
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: { author: { select: { id: true, name: true, avatarUrl: true } } },
    },
});

function serializeIdeas(ideas) {
    return ideas.map(({ _count, votes, ...idea }) => ({
        ...idea,
        voteCount: _count.votes,
        myVote: votes.length > 0,
        comments: idea.comments.reverse(),
    })).sort((a, b) => a.dayNumber - b.dayNumber || b.voteCount - a.voteCount || Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

async function getIdeas(tripId, userId) {
    const ideas = await prisma.tripPlaceIdea.findMany({
        where: { tripId },
        orderBy: [{ dayNumber: 'asc' }, { createdAt: 'asc' }],
        include: includeIdea(userId),
    });
    return serializeIdeas(ideas);
}

function broadcast(req, tripId) {
    req.app.get('io')?.to(`trip:${tripId}`).emit('trip_place_ideas_updated', { tripId });
}

export const listTripPlaceIdeas = async (req, res) => {
    const trip = await prisma.trip.findUnique({
        where: { id: req.params.id },
        include: { members: { select: { userId: true, status: true } } },
    });
    if (!trip || !canViewTrip(trip, req.user)) throw new AppError('Trip not found.', 404);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: await getIdeas(trip.id, req.user?.id) });
};

export const createTripPlaceIdea = async (req, res) => {
    const trip = await assertTripParticipant(req.params.id, req.user);
    const data = parsePlaceIdea(req.body, trip);
    const idea = await prisma.tripPlaceIdea.create({
        data: { ...data, tripId: trip.id, authorId: req.user.id },
    });
    broadcast(req, trip.id);
    res.status(201).json({ success: true, data: idea });
};

export const deleteTripPlaceIdea = async (req, res) => {
    await assertTripParticipant(req.params.id, req.user);
    const idea = await prisma.tripPlaceIdea.findFirst({
        where: { id: req.params.ideaId, tripId: req.params.id },
        include: { trip: { select: { organizerId: true } } },
    });
    if (!idea) throw new AppError('Place idea not found.', 404);
    if (idea.authorId !== req.user.id && idea.trip.organizerId !== req.user.id && req.user.role !== 'ADMIN') {
        throw new AppError('Only the author or trip organizer can remove this idea.', 403);
    }
    await prisma.tripPlaceIdea.delete({ where: { id: idea.id } });
    broadcast(req, idea.tripId);
    res.json({ success: true, message: 'Place idea removed.' });
};

export const voteForTripPlaceIdea = async (req, res) => {
    const trip = await assertTripParticipant(req.params.id, req.user);
    const idea = await prisma.tripPlaceIdea.findFirst({ where: { id: req.params.ideaId, tripId: trip.id } });
    if (!idea) throw new AppError('Place idea not found.', 404);
    if (typeof req.body?.vote !== 'boolean') throw new AppError('Vote must be true or false.', 400);
    if (req.body.vote) {
        await prisma.tripPlaceIdeaVote.upsert({
            where: { ideaId_userId: { ideaId: idea.id, userId: req.user.id } },
            create: { ideaId: idea.id, userId: req.user.id },
            update: {},
        });
    } else {
        await prisma.tripPlaceIdeaVote.deleteMany({ where: { ideaId: idea.id, userId: req.user.id } });
    }
    broadcast(req, trip.id);
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: await getIdeas(trip.id, req.user.id) });
};

export const commentOnTripPlaceIdea = async (req, res) => {
    const trip = await assertTripParticipant(req.params.id, req.user);
    const idea = await prisma.tripPlaceIdea.findFirst({ where: { id: req.params.ideaId, tripId: trip.id } });
    if (!idea) throw new AppError('Place idea not found.', 404);
    const body = cleanText(req.body?.body, 'Comment', 800, { required: true });
    const comment = await prisma.tripPlaceIdeaComment.create({
        data: { ideaId: idea.id, authorId: req.user.id, body },
        include: { author: { select: { id: true, name: true, avatarUrl: true } } },
    });
    broadcast(req, trip.id);
    res.status(201).json({ success: true, data: comment });
};
