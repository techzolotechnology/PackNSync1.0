import { createHash } from 'node:crypto';
import { prisma } from './prisma.js';

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const CACHE_SCHEMA_VERSION = 1;
const CACHEABLE_INTERESTS = new Set([
    'food', 'coffee', 'nightlife', 'temples', 'nature', 'shopping',
    'beaches', 'history', 'photography', 'adventure', 'wellness',
]);

export function explorePlanCacheKey(prefs) {
    const destination = String(prefs.destination).trim().replace(/\s+/g, ' ');
    const interests = [...new Set((prefs.interests || []).map((value) => String(value).trim().toLowerCase()))].sort();
    const includesPrivateDetail = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[\d\s().-]{8,}\d)|\b-?\d{1,2}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}\b|\b\d{1,5}\s+[\w.-]+\s+(?:street|st\.?|road|rd\.?|lane|ln\.?|avenue|ave\.?|drive|dr\.?)\b/i.test(destination);
    if (prefs.notes || includesPrivateDetail || interests.some((interest) => !CACHEABLE_INTERESTS.has(interest))) return null;

    const days = Math.round((new Date(prefs.endDate) - new Date(prefs.startDate)) / 86400000) + 1;
    const fingerprint = JSON.stringify([
        CACHE_SCHEMA_VERSION,
        process.env.EXPLORE_OPENAI_MODEL || 'gpt-6-luna',
        destination.toLowerCase(),
        days,
        prefs.pace,
        prefs.budget,
        prefs.travelerType,
        interests,
    ]);
    return createHash('sha256').update(fingerprint).digest('hex');
}

export async function getReusableExplorePlan(prefs) {
    const cacheKey = explorePlanCacheKey(prefs);
    if (!cacheKey) return null;

    try {
        const cached = await prisma.explorePlanCache.findUnique({ where: { cacheKey } });
        if (!cached) return null;
        if (cached.expiresAt <= new Date()) {
            await prisma.explorePlanCache.delete({ where: { cacheKey } });
            return null;
        }
        return cached.payload;
    } catch (error) {
        console.warn('[explorePlanner] cache read failed:', error.message);
        return null;
    }
}

export async function storeReusableExplorePlan(prefs, payload) {
    const cacheKey = explorePlanCacheKey(prefs);
    if (!cacheKey) return;

    try {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + CACHE_TTL_MS);
        await prisma.explorePlanCache.upsert({
            where: { cacheKey },
            create: { cacheKey, payload, expiresAt },
            update: { payload, expiresAt },
        });
        await prisma.explorePlanCache.deleteMany({ where: { expiresAt: { lt: now } } });
    } catch (error) {
        console.warn('[explorePlanner] cache write failed:', error.message);
    }
}
