import jwt from 'jsonwebtoken';
import { prisma } from '../utils/prisma.js';

function readCookie(header, name) {
    if (!header) return null;
    for (const part of String(header).split(';')) {
        const [key, ...rest] = part.trim().split('=');
        if (key === name) { try { return decodeURIComponent(rest.join('=')); } catch { return null; } }
    }
    return null;
}

/** tripId -> Map(userId -> Set(socketId)) */
const tripPresence = new Map();

function getTripPresenceUserIds(tripId) {
    const users = tripPresence.get(tripId);
    return users ? [...users.keys()] : [];
}

function addPresence(tripId, userId, socketId) {
    if (!tripPresence.has(tripId)) tripPresence.set(tripId, new Map());
    const users = tripPresence.get(tripId);
    if (!users.has(userId)) users.set(userId, new Set());
    users.get(userId).add(socketId);
}

function removePresence(tripId, userId, socketId) {
    const users = tripPresence.get(tripId);
    if (!users) return false;
    const sockets = users.get(userId);
    if (!sockets) return false;
    sockets.delete(socketId);
    if (sockets.size === 0) users.delete(userId);
    if (users.size === 0) tripPresence.delete(tripId);
    return true;
}

function removeSocketFromAllTrips(socketId, userId) {
    const changed = [];
    for (const [tripId, users] of tripPresence.entries()) {
        const sockets = users.get(userId);
        if (!sockets?.has(socketId)) continue;
        removePresence(tripId, userId, socketId);
        changed.push(tripId);
    }
    return changed;
}

const validTripId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 100;

export function evictTripUser(io, tripId, userId) {
    if (!io || !validTripId(tripId) || !userId) return;
    io.in(`user:${userId}`).socketsLeave(`trip:${tripId}`);
    const users = tripPresence.get(tripId);
    if (users) {
        users.delete(userId);
        if (!users.size) tripPresence.delete(tripId);
    }
    io.to(`trip:${tripId}`).emit('trip_presence', { tripId, onlineUserIds: getTripPresenceUserIds(tripId) });
}

export function evictTripRoom(io, tripId) {
    if (!io || !validTripId(tripId)) return;
    io.in(`trip:${tripId}`).socketsLeave(`trip:${tripId}`);
    tripPresence.delete(tripId);
}

export function disconnectUserSockets(io, userId) {
    if (io && userId) io.in(`user:${userId}`).disconnectSockets(true);
}

async function canAccessTripChat(tripId, userId) {
    if (!validTripId(tripId) || !userId) return false;
    const trip = await prisma.trip.findUnique({
        where: { id: tripId },
        select: {
            organizerId: true,
            members: {
                where: { userId, status: 'APPROVED' },
                select: { id: true },
                take: 1,
            },
        },
    });
    if (!trip) return false;
    return trip.organizerId === userId || trip.members.length > 0;
}

async function getTripChatRecipientIds(tripId, excludeUserId) {
    const trip = await prisma.trip.findUnique({
        where: { id: tripId },
        select: {
            organizerId: true,
            members: {
                where: { status: 'APPROVED' },
                select: { userId: true },
            },
        },
    });
    if (!trip) return [];
    const ids = new Set([trip.organizerId, ...trip.members.map((m) => m.userId)]);
    ids.delete(excludeUserId);
    return [...ids];
}

export const registerSocketHandlers = (io) => {
    io.use(async (socket, next) => {
        // Identity comes only from a verified access token, never from a
        // client-supplied user id.
        const opaqueOrigin = socket.handshake.headers?.origin === 'null';
        const token = socket.handshake.auth?.token
            || (!opaqueOrigin && readCookie(socket.handshake.headers?.cookie, 'access_token'));
        if (!token) return next(new Error('Unauthenticated'));
        try {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const user = await prisma.user.findUnique({
                where: { id: decoded.sub },
                select: { id: true, isBanned: true },
            });
            if (!user || user.isBanned) return next(new Error('Unauthenticated'));
            const expiry = Number(decoded.exp) * 1000;
            if (!Number.isFinite(expiry) || expiry <= Date.now()) return next(new Error('Unauthenticated'));
            socket.userId = user.id;
            socket.tokenExpiresAt = expiry;
            next();
        } catch {
            next(new Error('Unauthenticated'));
        }
    });

    io.on('connection', (socket) => {
        console.log(`🔌 Socket connected: ${socket.id} (user: ${socket.userId})`);
        socket.join(`user:${socket.userId}`);
        const expires = setTimeout(() => socket.disconnect(true), Math.max(0, socket.tokenExpiresAt - Date.now()));
        expires.unref?.();
        // Bound high-frequency chat events per connection; enforce token lifetime on all incoming events.
        let started = Date.now(), chatEvents = 0;
        const limited = new Set(['join_trip_room','leave_trip_room','send_message','typing']);
        socket.use(([event], next) => {
            if (Date.now() >= socket.tokenExpiresAt) {
                next(new Error('Unauthenticated'));
                socket.disconnect(true);
                return;
            }
            if (limited.has(event)) {
                if (Date.now() - started >= 60_000) { started = Date.now(); chatEvents = 0; }
                if (++chatEvents > 180) return next(new Error('Too many chat requests.'));
            }
            next();
        });

        socket.on('join_trip_room', async (tripId) => {
            try {
                const allowed = await canAccessTripChat(tripId, socket.userId);
                if (!allowed) {
                    socket.emit('error', { message: 'Not allowed to join this trip chat.' });
                    return;
                }
                socket.join(`trip:${tripId}`);
                addPresence(tripId, socket.userId, socket.id);
                const onlineUserIds = getTripPresenceUserIds(tripId);
                io.to(`trip:${tripId}`).emit('trip_presence', { tripId, onlineUserIds });
            } catch (err) {
                socket.emit('error', { message: 'Failed to join trip chat.' });
            }
        });

        socket.on('leave_trip_room', (tripId) => {
            if (!validTripId(tripId)) return;
            socket.leave(`trip:${tripId}`);
            removePresence(tripId, socket.userId, socket.id);
            io.to(`trip:${tripId}`).emit('trip_presence', {
                tripId,
                onlineUserIds: getTripPresenceUserIds(tripId),
            });
        });

        socket.on('send_message', async (payload) => {
            const { tripId, content, clientTempId } = payload && typeof payload === 'object' ? payload : {};
            if (!validTripId(tripId) || typeof content !== 'string' || !content.trim() || (clientTempId != null && (typeof clientTempId !== 'string' || clientTempId.length > 100))) return;

            try {
                const allowed = await canAccessTripChat(tripId, socket.userId);
                if (!allowed) {
                    socket.emit('error', {
                        message: 'Not allowed to send messages in this trip.',
                        clientTempId,
                    });
                    return;
                }

                const message = await prisma.message.create({
                    data: {
                        tripId,
                        userId: socket.userId,
                        content: content.trim().slice(0, 2000),
                    },
                    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
                });

                const payload = { ...message, clientTempId: clientTempId || null };
                io.to(`trip:${tripId}`).emit('new_message', payload);

                const recipients = await getTripChatRecipientIds(tripId, socket.userId);
                for (const userId of recipients) {
                    io.to(`user:${userId}`).emit('chat_activity', {
                        tripId,
                        message: payload,
                    });
                }
            } catch (err) {
                socket.emit('error', {
                    message: 'Failed to send message.',
                    clientTempId,
                });
            }
        });

        socket.on('typing', async (payload) => {
            const { tripId, isTyping } = payload && typeof payload === 'object' ? payload : {};
            if (!validTripId(tripId) || typeof isTyping !== 'boolean' || !socket.rooms.has(`trip:${tripId}`)) return;
            try {
                if (!(await canAccessTripChat(tripId, socket.userId))) { evictTripUser(io, tripId, socket.userId); return; }
                socket.to(`trip:${tripId}`).emit('user_typing', { userId: socket.userId, isTyping });
            } catch { /* Fail closed if current membership cannot be checked. */ }
        });

        socket.on('vote', async ({ pollId, selectedOption } = {}) => {
            try {
                const poll = pollId
                    ? await prisma.poll.findUnique({ where: { id: pollId } })
                    : null;
                if (!poll || !poll.options.includes(selectedOption)) {
                    socket.emit('error', { message: 'Invalid poll vote.' });
                    return;
                }
                if (poll.endsAt && poll.endsAt < new Date()) {
                    socket.emit('error', { message: 'This poll has closed.' });
                    return;
                }
                const tripId = poll.tripId;
                if (!(await canAccessTripChat(tripId, socket.userId))) {
                    socket.emit('error', { message: 'Not allowed to vote in this trip.' });
                    return;
                }

                await prisma.pollVote.upsert({
                    where: { pollId_userId: { pollId, userId: socket.userId } },
                    update: { selectedOption },
                    create: { pollId, userId: socket.userId, selectedOption },
                });

                const votes = await prisma.pollVote.findMany({ where: { pollId } });
                io.to(`trip:${tripId}`).emit('poll_updated', { pollId, votes });
            } catch (err) {
                socket.emit('error', { message: 'Failed to record vote.' });
            }
        });

        socket.on('disconnect', () => {
            clearTimeout(expires);
            const changedTrips = removeSocketFromAllTrips(socket.id, socket.userId);
            for (const tripId of changedTrips) {
                io.to(`trip:${tripId}`).emit('trip_presence', {
                    tripId,
                    onlineUserIds: getTripPresenceUserIds(tripId),
                });
            }
            console.log(`🔌 Socket disconnected: ${socket.id}`);
        });
    });
};
