import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';

const INTERESTS = new Set(['group-trips', 'solo-travel', 'food', 'nature', 'culture', 'adventure', 'weekend-getaways']);
const SOURCES = new Set(['friend', 'instagram', 'linkedin', 'whatsapp', 'google', 'other']);

export const joinWaitlist = async (req, res) => {
    if (typeof req.body?.company === 'string' && req.body.company.trim()) {
        return res.status(200).json({ success: true, message: 'You’re on the list. We’ll share occasional PickAndSync updates.' });
    }
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const city = typeof req.body?.city === 'string' ? req.body.city.trim() : '';
    const interests = Array.isArray(req.body?.interests) ? [...new Set(req.body.interests.filter((item) => INTERESTS.has(item)))] : [];
    const inviteSource = SOURCES.has(req.body?.inviteSource) ? req.body.inviteSource : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new AppError('Enter a valid email address.', 400);
    if (city.length < 2 || city.length > 100 || /[<>]/.test(city)) throw new AppError('Enter a valid city.', 400);
    if (!interests.length || !inviteSource || req.body?.consent !== true) throw new AppError('Choose a travel interest and invite source, then accept the email update consent.', 400);
    await prisma.waitlistSignup.upsert({
        where: { email },
        create: { email, city, interests, inviteSource, consentAt: new Date() },
        update: { city, interests, inviteSource, consentAt: new Date() },
    });
    res.status(200).json({ success: true, message: 'You’re on the list. We’ll share occasional PickAndSync updates.' });
};
