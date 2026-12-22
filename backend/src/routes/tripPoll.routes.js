import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { createHash } from 'node:crypto';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { optionalAuth } from '../middleware/auth.middleware.js';
import { sendMail } from '../utils/mailer.js';

export const tripPollRouter = Router();
const day = 86400000;
// Allow normal vote edits while bounding anonymous retries and database load.
const voteLimiter = rateLimit({ windowMs: 3600000, max: 60, standardHeaders: true, legacyHeaders: false });
const pollIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const integer = (n, min = 0, max = 10000000) => Number.isInteger(n) && n >= min && n <= max;
const label = (value, max) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\p{Cc}<>]/u.test(value);
const validDay = (s) =>
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s);

export function parsePoll({ title, dates, fixed, individual, ceiling, target, deadline }) {
    const end = new Date(deadline);
    if (
        !label(title, 80) ||
        !integer(fixed) ||
        !integer(individual) ||
        !integer(ceiling, 1) ||
        !integer(target, 2, 30) ||
        typeof deadline !== 'string' ||
        !(end > Date.now()) ||
        !Array.isArray(dates) ||
        dates.length < 1 ||
        dates.length > 8 ||
        new Set(dates).size !== dates.length ||
        !dates.every(
            (d) => validDay(d) && new Date(d + 'T00:00:00+05:30') > end && Date.parse(d) < Date.now() + 366 * day,
        )
    ) {
        throw new AppError(
            'Check costs and choose unique dates within a year, after the voting deadline (India time).',
            400,
        );
    }
    return { title: title.trim(), dates: [...dates].sort(), fixed, individual, ceiling, target, deadline: end };
}

export function summary({ votes, ...poll }, key) {
    const options = poll.dates
        .map((date) => {
            const confirmed = votes.filter((v) => v.choice === 'Yes' && v.dates.includes(date));
            const maybe = votes.filter((v) => v.choice === 'Maybe' && v.dates.includes(date)).length;
            return { date, confirmed, maybe };
        })
        .sort((a, b) => b.confirmed.length - a.confirmed.length || b.maybe - a.maybe);
    const { date, confirmed, maybe } = options[0];
    const count = confirmed.length;
    const price = count ? Math.ceil(poll.fixed / count) + poll.individual : null;
    const minimum =
        poll.ceiling < poll.individual || (poll.ceiling === poll.individual && poll.fixed)
            ? null
            : Math.max(2, Math.ceil(poll.fixed / (poll.ceiling - poll.individual || 1)));
    const mine = votes.find((v) => v.key === key);
    return {
        ...poll,
        date,
        price,
        minimum,
        maybe,
        count,
        replies: votes.length,
        ready: Math.min(100, Math.floor((100 * count) / poll.target)),
        fits: count >= 3 ? confirmed.filter((v) => v.budget >= price).length : null,
        members: confirmed.map((v) => v.name),
        options: options.map((o) => ({ date: o.date, count: o.confirmed.length, maybe: o.maybe })),
        mine: mine
            ? {
                  name: mine.name,
                  choice: mine.choice,
                  dates: mine.dates,
                  budget: mine.budget,
                  remind: !!mine.reminderUser,
              }
            : null,
    };
}

tripPollRouter.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
});
tripPollRouter.post('/', rateLimit({ windowMs: 3600000, max: 20 }), async (req, res) => {
    const poll = await prisma.tripPoll.create({ data: parsePoll(req.body || {}) });
    res.status(201).json({ id: poll.id });
});

tripPollRouter.post('/:id', voteLimiter, optionalAuth, async (req, res) => {
    const { secret, vote } = req.body || {};
    if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret) || !pollIdPattern.test(req.params.id))
        throw new AppError('Invalid invitation or browser key.', 400);
    const pollId = req.params.id;
    const key = createHash('sha256')
        .update(pollId + secret)
        .digest('hex');
    const load = () => prisma.tripPoll.findUnique({ where: { id: pollId }, include: { votes: true } });
    let poll = await load();
    if (!poll) throw new AppError('This invitation is invalid or expired.', 404);
    if (vote !== undefined) {
        if (poll.deadline <= new Date()) throw new AppError('Voting has closed.', 409);
        const { name, dates, budget, choice, remind } = vote || {};
        if (
            !label(name, 32) ||
            !['Yes', 'Maybe', 'No'].includes(choice) ||
            !integer(budget) ||
            !Array.isArray(dates) ||
            dates.length > 8 ||
            (choice !== 'No' && (!dates.length || !budget)) ||
            !dates.every((d) => poll.dates.includes(d))
        )
            throw new AppError('Check your name, dates and budget.', 400);
        if (remind && !req.user?.email)
            throw new AppError('Sign in with email for reminders or untick the box.', 400);
        const data = {
            name: name.trim(),
            dates: choice === 'No' ? [] : dates,
            budget: choice === 'No' ? 0 : budget,
            choice,
            reminderUser: remind && choice === 'Maybe' ? req.user.id : null,
        };
        try {
            await prisma.$transaction(async (tx) => {
                const [lockedPoll] = await tx.$queryRaw`SELECT "deadline" FROM "TripPoll" WHERE "id" = ${pollId} FOR UPDATE`;
                if (!lockedPoll) throw new AppError('This invitation is invalid or expired.', 404);
                if (lockedPoll.deadline <= new Date()) throw new AppError('Voting has closed.', 409);
                const exists = await tx.tripPollVote.findUnique({ where: { pollId_key: { pollId, key } } });
                if (!exists && (await tx.tripPollVote.count({ where: { pollId } })) >= 30)
                    throw new AppError('This poll is full.', 409);
                await tx.tripPollVote.upsert({
                    where: { pollId_key: { pollId, key } },
                    create: { pollId, key, ...data },
                    update: data,
                });
            });
        } catch (err) {
            if (err.code === 'P2002')
                throw new AppError('Name taken. Add an initial or edit from your original browser.', 409);
            throw err;
        }
        poll = await load();
    }
    res.json(summary(poll, key));
});

export async function remindPolls(now = new Date(), deliver = sendMail) {
    await prisma.tripPoll.deleteMany({ where: { deadline: { lt: new Date(+now - 30 * day) } } });
    const due = await prisma.tripPollVote.findMany({
        where: {
            reminderUser: { not: null },
            choice: 'Maybe',
            poll: { deadline: { gt: now, lte: new Date(+now + day) } },
        },
        take: 100,
    });
    for (const { pollId, key, reminderUser } of due) {
        const where = { pollId, key, reminderUser };
        const user = await prisma.user.findUnique({ where: { id: reminderUser }, select: { email: true } });
        if (!(await prisma.tripPollVote.updateMany({ where, data: { reminderUser: null } })).count || !user?.email)
            continue;
        const url = 'https://pickandsync.com/tools/trip-pakki-hai/#' + pollId;
        try {
            await deliver({
                to: user.email,
                subject: 'Your group trip vote closes soon',
                text: 'Confirm your plans: ' + url,
                html: '<a href="' + url + '">Confirm your plans before voting closes</a>',
            });
        } catch {
            await prisma.tripPollVote.updateMany({
                where: { pollId, key, choice: 'Maybe', reminderUser: null },
                data: { reminderUser },
            });
            console.warn('[poll] Reminder delivery failed, retry scheduled');
        }
    }
}
