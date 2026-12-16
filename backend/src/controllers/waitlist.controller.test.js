import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../utils/prisma.js', () => ({ prisma: { waitlistSignup: { upsert: vi.fn() } } }));
import { prisma } from '../utils/prisma.js';
import { joinWaitlist } from './waitlist.controller.js';

const response = () => { const res = { status: vi.fn(), json: vi.fn() }; res.status.mockReturnValue(res); return res; };
describe('waitlist signup', () => {
    beforeEach(() => vi.clearAllMocks());
    it('normalizes email and stores only allowed interests after consent', async () => {
        const res = response();
        await joinWaitlist({ body: { email: '  TRAVEL@example.com ', city: 'Delhi', interests: ['group-trips', 'bad-value'], inviteSource: 'google', consent: true } }, res);
        expect(prisma.waitlistSignup.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { email: 'travel@example.com' }, create: expect.objectContaining({ interests: ['group-trips'], city: 'Delhi' }) }));
        expect(res.status).toHaveBeenCalledWith(200);
    });
    it('rejects missing consent, unsupported source, and malformed email', async () => {
        for (const body of [
            { email: 'a@b.com', city: 'Delhi', interests: ['food'], inviteSource: 'other' },
            { email: 'no-email', city: 'Delhi', interests: ['food'], inviteSource: 'other', consent: true },
        ]) await expect(joinWaitlist({ body }, response())).rejects.toMatchObject({ statusCode: 400 });
        expect(prisma.waitlistSignup.upsert).not.toHaveBeenCalled();
    });
    it('silently discards bot submissions caught by the honeypot', async () => {
        const res = response();
        await joinWaitlist({ body: { company: 'spam' } }, res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(prisma.waitlistSignup.upsert).not.toHaveBeenCalled();
    });
});
