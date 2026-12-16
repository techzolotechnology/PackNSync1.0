import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../utils/prisma.js', () => ({ prisma: {
    tripSavedMedia: { create: vi.fn(), findMany: vi.fn() },
} }));
vi.mock('../utils/tripAccess.js', () => ({ assertTripParticipant: vi.fn() }));
vi.mock('../utils/exploreGooglePlaces.js', () => ({ googlePlacesTextSearch: vi.fn() }));
vi.mock('sharp', () => ({ default: vi.fn() }));
vi.mock('sharp', () => ({ default: vi.fn(() => ({
    rotate() { return this; }, resize() { return this; }, jpeg() { return this; },
    toBuffer: vi.fn().mockResolvedValue(Buffer.from('safe-image')),
})) }));
vi.mock('tesseract.js', () => ({ default: { recognize: vi.fn().mockResolvedValue({ data: { text: 'Visit Robber’s Cave in Dehradun', confidence: 92 } }) } }));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: { uploader: { upload: vi.fn() }, url: vi.fn() }, isCloudinaryConfigured: () => false }));

import { prisma } from '../utils/prisma.js';
import { assertTripParticipant } from '../utils/tripAccess.js';
import { googlePlacesTextSearch } from '../utils/exploreGooglePlaces.js';
import { importTripSavedMedia, listTripSavedMedia, validateSocialUrl } from './tripSavedMedia.controller.js';

const trip = { id: 'trip-1', destination: 'Dehradun' };
const user = { id: 'member-1' };
const response = () => {
    const res = { set: vi.fn(), status: vi.fn(), json: vi.fn() };
    res.set.mockReturnValue(res);
    res.status.mockReturnValue(res);
    return res;
};

describe('trip saved media import', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        assertTripParticipant.mockResolvedValue(trip);
        googlePlacesTextSearch.mockResolvedValue([{ id: 'p1', placeId: 'p1', name: 'Robber’s Cave', address: 'Dehradun', lat: 30.38, lng: 78.07 }]);
    });

    it('only accepts HTTPS links from supported public social platforms', () => {
        expect(validateSocialUrl('https://www.instagram.com/p/abc/')).toContain('instagram.com');
        for (const value of ['http://instagram.com/x', 'https://127.0.0.1/x', 'https://instagram.com@evil.example/x', 'https://evil.example/x']) {
            expect(() => validateSocialUrl(value)).toThrow();
        }
    });

    it('lists saved imports only after participant authorization and disables caching', async () => {
        prisma.tripSavedMedia.findMany.mockResolvedValue([]);
        const res = response();
        await listTripSavedMedia({ params: { id: trip.id }, user }, res);
        expect(assertTripParticipant).toHaveBeenCalledWith(trip.id, user);
        expect(res.set).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
    });

    it('stores plain travel notes and bounded place matches', async () => {
        prisma.tripSavedMedia.create.mockImplementation(async ({ data }) => ({ id: 'saved-1', ...data }));
        const res = response();
        await importTripSavedMedia({
            params: { id: trip.id }, user, body: { text: 'Visit Robber’s Cave in Dehradun during the afternoon.' }, app: { get: () => null },
        }, res);
        expect(googlePlacesTextSearch).toHaveBeenCalledWith(expect.objectContaining({ query: expect.stringContaining('Dehradun'), limit: 5 }));
        expect(prisma.tripSavedMedia.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ sourceKind: 'TEXT', authorId: user.id }) }));
        expect(res.status).toHaveBeenCalledWith(201);
    });

    it('requires caption text for a social URL and rejects markup and oversized notes', async () => {
        await expect(importTripSavedMedia({ params: { id: trip.id }, user, body: { sourceUrl: 'https://www.instagram.com/p/example/' } }, response()))
            .rejects.toMatchObject({ statusCode: 400 });
        await expect(importTripSavedMedia({ params: { id: trip.id }, user, body: { text: '<script>alert(1)</script>' } }, response()))
            .rejects.toMatchObject({ statusCode: 400 });
        await expect(importTripSavedMedia({ params: { id: trip.id }, user, body: { text: 'a'.repeat(5001) } }, response()))
            .rejects.toMatchObject({ statusCode: 400 });
        expect(prisma.tripSavedMedia.create).not.toHaveBeenCalled();
    });

    it('OCRs a screenshot and stores the extracted travel clues without retaining the upload buffer', async () => {
        prisma.tripSavedMedia.create.mockImplementation(async ({ data }) => ({ id: 'saved-image', ...data }));
        const res = response();
        await importTripSavedMedia({
            params: { id: trip.id }, user, body: {}, file: { buffer: Buffer.from('untrusted-image') }, app: { get: () => null },
        }, res);
        expect(prisma.tripSavedMedia.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ sourceKind: 'SCREENSHOT', extractedText: 'Visit Robber’s Cave in Dehradun' }),
        }));
        expect(res.status).toHaveBeenCalledWith(201);
    });
});
