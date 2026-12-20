import { describe, it, expect, vi } from 'vitest';
import express from 'express';
import 'express-async-errors';
import request from 'supertest';
const { prisma } = vi.hoisted(() => ({ prisma: {
    tripPoll: { findUnique: vi.fn(), deleteMany: vi.fn() },
    user: { findUnique: vi.fn() },
    tripPollVote: { findMany: vi.fn(), updateMany: vi.fn() },
} }));
vi.mock('../utils/prisma.js', () => ({ prisma }));
import { parsePoll, summary, remindPolls, tripPollRouter } from './tripPoll.routes.js';

const app = express();
app.use(express.json());
app.use('/api/trip-polls', tripPollRouter);
app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ message: err.message }));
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
    it('rejects modified invitation IDs before querying poll data', async () => {
        await request(app).post('/api/trip-polls/not-a-poll-id').send({ secret: 'a'.repeat(64) }).expect(400);
        expect(prisma.tripPoll.findUnique).not.toHaveBeenCalled();

        const changedId = '00000000-0000-4000-8000-000000000000';
        prisma.tripPoll.findUnique.mockResolvedValueOnce(null);
        await request(app).post(`/api/trip-polls/${changedId}`).send({ secret: 'b'.repeat(64) }).expect(404);
        expect(prisma.tripPoll.findUnique).toHaveBeenCalledWith({
            where: { id: changedId }, include: { votes: true },
        });
    });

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
});
