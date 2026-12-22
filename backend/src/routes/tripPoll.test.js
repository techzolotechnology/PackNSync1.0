import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import 'express-async-errors';
import { parsePoll, summary, remindPolls } from './tripPoll.routes.js';
import { prisma } from '../utils/prisma.js';

vi.mock('../utils/prisma.js', () => ({
    prisma: {
        tripPoll: { create: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn() },
        user: { findUnique: vi.fn() },
        tripPollVote: { findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn(), count: vi.fn(), upsert: vi.fn() },
        $transaction: vi.fn(),
        $queryRaw: vi.fn(),
    },
}));
const { tripPollRouter } = await import('./tripPoll.routes.js');
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));
app.use('/polls', tripPollRouter);
app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
const date = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const plan = {
    title: 'Weekend',
    dates: [date(5), date(4)],
    fixed: 18000,
    individual: 1200,
    ceiling: 5200,
    target: 6,
    deadline: new Date(Date.now() + 86400000).toISOString(),
};
const votes = ['A', 'B', 'C', 'D', 'E'].map((name, i) => ({
    name,
    key: 'secret' + i,
    choice: 'Yes',
    budget: 4900 + i,
    dates: [date(4)],
    reminderUser: 'private',
}));

describe('Trip Pakki Hai', () => {
    beforeEach(() => vi.clearAllMocks());

    it('sorts dates and rejects impossible dates, oversized groups and invalid money', () => {
        expect(parsePoll(plan).dates[0]).toBe(date(4));
        for (const change of [
            { dates: [date(1)] },
            { dates: [date(4), date(4)] },
            { dates: ['2027-02-30'] },
            { fixed: -1 },
            { individual: 1.1 },
            { target: 31 },
            { deadline: 'invalid' },
            { title: ' ' },
        ]) {
            expect(() => parsePoll({ ...plan, ...change })).toThrow();
        }
    });
    it('protects private votes and suppresses small groups', () => {
        const guest = summary({ ...plan, votes: votes.slice(0, 2) }, 'other');
        expect(guest.fits).toBeNull();
        expect(guest.mine).toBeNull();
        expect(JSON.stringify(guest)).not.toMatch(/secret|private|4900/);
        expect(summary({ ...plan, votes }, 'secret2').mine.budget).toBe(4902);
    });
    it('counts only confirmed members on the same date and rounds costs up', () => {
        const result = summary(
            { ...plan, votes: [...votes, { ...votes[0], choice: 'Maybe' }, { ...votes[1], choice: 'No' }] },
            'other',
        );
        expect(result).toMatchObject({ count: 5, maybe: 1, ready: 83, price: 4800, minimum: 5, fits: 5 });
        expect(summary({ ...plan, votes: [], ceiling: 1100 }, 'other')).toMatchObject({
            price: null,
            minimum: null,
        });
        expect(summary({ ...plan, votes, fixed: 18001 }, 'other').price).toBe(4801);
    });
    it('claims reminders once across concurrent workers and requeues failures', async () => {
        const row = { pollId: 'test', key: 'key', reminderUser: 'user' };
        prisma.tripPollVote.findMany.mockResolvedValue([row]);
        prisma.user.findUnique.mockResolvedValue({ email: 'qa@example.invalid' });
        prisma.tripPollVote.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
        const deliver = vi.fn();
        await Promise.all([remindPolls(new Date(), deliver), remindPolls(new Date(), deliver)]);
        expect(deliver).toHaveBeenCalledTimes(1);
        prisma.tripPollVote.updateMany.mockResolvedValue({ count: 1 });
        await remindPolls(new Date(), deliver.mockRejectedValueOnce(new Error('offline')));
        expect(prisma.tripPollVote.updateMany).toHaveBeenLastCalledWith(
            expect.objectContaining({ data: { reminderUser: 'user' } }),
        );
    });

    it('rejects malformed or tampered invitation IDs before database access', async () => {
        for (const id of [
            '1 OR 1=1', "' OR '1'='1", '../00000000-0000-0000-0000-000000000000', 'not-a-uuid',
            '------------------------------------', '00000000-0000-0000-0000-00000000000g',
        ]) {
            const response = await request(app).post(`/polls/${encodeURIComponent(id)}`).send({ secret: 'a'.repeat(64) });
            expect(response.status).toBe(400);
            expect(response.body.message).toBe('Invalid invitation or browser key.');
        }
        for (const path of [
            '/polls/%2F00000000-0000-0000-0000-000000000000',
            '/polls/%252F00000000-0000-0000-0000-000000000000',
            '/polls/%2e%2e%2f00000000-0000-0000-0000-000000000000',
        ]) {
            const response = await request(app).post(path).send({ secret: 'a'.repeat(64) });
            expect(response.status).toBe(400);
            expect(response.body.message).toBe('Invalid invitation or browser key.');
        }
        expect(prisma.tripPoll.findUnique).not.toHaveBeenCalled();
    });

    it('rate limits anonymous poll creation without inserting the rejected poll', async () => {
        prisma.tripPoll.create.mockImplementation(async () => ({ id: '00000000-0000-0000-0000-000000000000' }));
        const create = () => request(app).post('/polls')
            .set('x-forwarded-for', '198.51.100.41')
            .send(plan);

        for (let count = 0; count < 20; count++) {
            const response = await create();
            expect(response.status).toBe(201);
        }
        const limited = await create();
        expect(limited.status).toBe(429);
        expect(prisma.tripPoll.create).toHaveBeenCalledTimes(20);
    });

    it('uses the route invitation ID even when the JSON body contains a different ID', async () => {
        const routeId = '00000000-0000-0000-0000-000000000000';
        prisma.tripPoll.findUnique.mockResolvedValue(null);

        await request(app).post(`/polls/${routeId}`).send({
            secret: 'a'.repeat(64), pollId: 'victim-poll-id',
        }).expect(404);

        expect(prisma.tripPoll.findUnique).toHaveBeenCalledWith({
            where: { id: routeId }, include: { votes: true },
        });
    });

    it('rejects tampered vote payloads without writing any vote', async () => {
        const pollId = '00000000-0000-0000-0000-000000000000';
        prisma.tripPoll.findUnique.mockResolvedValue({ ...plan, id: pollId, votes: [] });
        const secret = 'b'.repeat(64);
        const invalidVotes = [
            { name: '<script>alert(1)</script>', choice: 'Yes', dates: [date(4)], budget: 5000 },
            { name: 'Guest', choice: 'Yes', dates: [date(99)], budget: 5000 },
            { name: 'Guest', choice: 'Yes', dates: [date(4)], budget: -1 },
            { name: 'Guest', choice: 'Maybe', dates: [date(4)], budget: 5000, remind: true },
        ];
        for (const vote of invalidVotes) {
            const response = await request(app).post(`/polls/${pollId}`).send({ secret, vote });
            expect(response.status).toBe(400);
            expect(prisma.$transaction).not.toHaveBeenCalled();
        }
        expect(prisma.tripPollVote.upsert).not.toHaveBeenCalled();
    });

    it('rejects a vote when the deadline passes while waiting for the poll lock', async () => {
        const pollId = '00000000-0000-0000-0000-000000000000';
        prisma.tripPoll.findUnique.mockResolvedValue({ ...plan, id: pollId, votes: [] });
        const upsert = vi.fn();
        prisma.$transaction.mockImplementation((work) => work({
            $queryRaw: vi.fn().mockResolvedValue([{ deadline: new Date(Date.now() - 1000) }]),
            tripPollVote: {
                findUnique: vi.fn().mockResolvedValue(null),
                count: vi.fn().mockResolvedValue(0),
                upsert,
            },
        }));

        const response = await request(app).post(`/polls/${pollId}`).send({
            secret: 'f'.repeat(64),
            vote: { name: 'Late voter', choice: 'Yes', dates: [date(4)], budget: 5000 },
        });

        expect(response.status).toBe(409);
        expect(response.body.message).toBe('Voting has closed.');
        expect(upsert).not.toHaveBeenCalled();
    });

    it('stores only a hash of a guest browser key and marks poll responses private', async () => {
        const pollId = '00000000-0000-0000-0000-000000000000';
        const secret = 'd'.repeat(64);
        const poll = { ...plan, id: pollId, votes: [] };
        const upsert = vi.fn();
        prisma.tripPoll.findUnique.mockResolvedValue(poll);
        prisma.$transaction.mockImplementation((work) =>
            work({
                $queryRaw: vi.fn().mockResolvedValue([{ deadline: new Date(plan.deadline) }]),
                tripPollVote: {
                    findUnique: vi.fn().mockResolvedValue(null),
                    count: vi.fn().mockResolvedValue(0),
                    upsert,
                },
            }),
        );

        const response = await request(app).post(`/polls/${pollId}`).send({
            secret,
            vote: { name: 'Guest', choice: 'Yes', dates: [date(4)], budget: 5000 },
        });

        expect(response.status).toBe(200);
        expect(response.headers['cache-control']).toContain('no-store');
        expect(upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { pollId_key: { pollId, key: createHash('sha256').update(pollId + secret).digest('hex') } },
            }),
        );
        expect(JSON.stringify(response.body)).not.toContain(secret);
    });

    it('rejects a 31st distinct voter while allowing an existing voter to edit', async () => {
        const pollId = '00000000-0000-0000-0000-000000000000';
        const secret = 'e'.repeat(64);
        const poll = { ...plan, id: pollId, votes: [] };
        const upsert = vi.fn();
        prisma.tripPoll.findUnique.mockResolvedValue(poll);
        prisma.$transaction.mockImplementation((work) => work({
            $queryRaw: vi.fn().mockResolvedValue([{ deadline: new Date(plan.deadline) }]),
            tripPollVote: {
                findUnique: vi.fn().mockResolvedValue(null),
                count: vi.fn().mockResolvedValue(30),
                upsert,
            },
        }));

        const blocked = await request(app).post(`/polls/${pollId}`).send({
            secret, vote: { name: 'Late voter', choice: 'Yes', dates: [date(4)], budget: 5000 },
        });
        expect(blocked.status).toBe(409);
        expect(blocked.body.message).toBe('This poll is full.');
        expect(upsert).not.toHaveBeenCalled();

        prisma.tripPoll.findUnique.mockReset().mockResolvedValue(poll);
        const editUpsert = vi.fn();
        prisma.$transaction.mockImplementation((work) => work({
            $queryRaw: vi.fn().mockResolvedValue([{ deadline: new Date(plan.deadline) }]),
            tripPollVote: {
                findUnique: vi.fn().mockResolvedValue({ pollId, key: createHash('sha256').update(pollId + secret).digest('hex') }),
                count: vi.fn(),
                upsert: editUpsert,
            },
        }));
        const edited = await request(app).post(`/polls/${pollId}`).send({
            secret, vote: { name: 'Original voter', choice: 'Maybe', dates: [date(5)], budget: 6000 },
        });
        expect(edited.status).toBe(200);
        expect(editUpsert).toHaveBeenCalledOnce();
    });

    it('returns a generic not-found response for valid-shape unknown IDs', async () => {
        prisma.tripPoll.findUnique.mockResolvedValue(null);
        const response = await request(app)
            .post('/polls/00000000-0000-0000-0000-000000000000')
            .send({ secret: 'c'.repeat(64) });
        expect(response.status).toBe(404);
        expect(response.body.message).toBe('This invitation is invalid or expired.');
    });

    it('rate limits repeated vote requests per client IP', async () => {
        const send = () => request(app).post('/polls/00000000-0000-0000-0000-000000000000')
            .set('x-forwarded-for', '198.51.100.40')
            .send({ secret: 'invalid' });
        for (let count = 0; count < 60; count++) expect((await send()).status).toBe(400);
        const limited = await send();
        expect(limited.status).toBe(429);
        expect(limited.headers['ratelimit-limit']).toBe('60');
    });
});
