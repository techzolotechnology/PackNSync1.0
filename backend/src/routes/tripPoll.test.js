import 'express-async-errors';
import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { parsePoll, summary, remindPolls, tripPollRouter } from './tripPoll.routes.js';
import { prisma } from '../utils/prisma.js';

vi.mock('../utils/prisma.js', () => ({
    prisma: {
        tripPoll: { create: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn() },
        user: { findUnique: vi.fn() },
        tripPollVote: { findMany: vi.fn(), updateMany: vi.fn() },
    },
}));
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

    it('keeps SQL-looking poll text as data and rejects a tampered poll URL before database access', async () => {
        const app = express();
        app.use(express.json());
        app.use('/', tripPollRouter);
        app.use((error, _req, res, next) =>
            error ? res.status(error.statusCode || 500).json({ message: error.message }) : next(),
        );

        const title = "Weekend' OR 1=1 --";
        prisma.tripPoll.create.mockResolvedValue({ id: '00000000-0000-4000-8000-000000000001' });
        await request(app).post('/').send({ ...plan, title }).expect(201);
        expect(prisma.tripPoll.create).toHaveBeenCalledWith({ data: expect.objectContaining({ title }) });

        await request(app)
            .post('/not-a-uuid%27%20OR%201%3D1--')
            .send({ secret: 'a'.repeat(64) })
            .expect(400);
        await request(app)
            .post('/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')
            .send({ secret: 'a'.repeat(64) })
            .expect(400);
        expect(prisma.tripPoll.findUnique).not.toHaveBeenCalled();
    });

    it('stores SQL-shaped voter names as ordinary vote data', async () => {
        const app = express();
        app.use(express.json());
        app.use('/', tripPollRouter);
        app.use((error, _req, res, next) =>
            error ? res.status(error.statusCode || 500).json({ message: error.message }) : next(),
        );

        const pollId = '00000000-0000-4000-8000-000000000001';
        const poll = { ...parsePoll(plan), id: pollId, votes: [] };
        const tx = {
            $queryRaw: vi.fn(),
            tripPollVote: {
                findUnique: vi.fn().mockResolvedValue(null),
                count: vi.fn().mockResolvedValue(0),
                upsert: vi.fn().mockResolvedValue({}),
            },
        };
        prisma.$transaction = vi.fn((work) => work(tx));
        prisma.tripPoll.findUnique.mockResolvedValueOnce(poll).mockResolvedValueOnce({ ...poll, votes: [] });
        const name = "A' OR 1=1 --";

        await request(app).post(`/${pollId}`).send({
            secret: 'a'.repeat(64),
            vote: { name, dates: [poll.dates[0]], budget: 4000, choice: 'Yes' },
        }).expect(200);

        expect(tx.tripPollVote.upsert).toHaveBeenCalledWith(expect.objectContaining({
            create: expect.objectContaining({ name }),
            update: expect.objectContaining({ name }),
        }));
    });
});
