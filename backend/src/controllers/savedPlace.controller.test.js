import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../utils/prisma.js', () => ({ prisma: { userSavedPlace: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() } } }));
import { prisma } from '../utils/prisma.js';
import { listSavedPlaces, removeSavedPlace, savePlace } from './savedPlace.controller.js';

const res = () => { const response = { status: vi.fn(), set: vi.fn(), json: vi.fn() }; response.status.mockReturnValue(response); response.set.mockReturnValue(response); return response; };
describe('personal saved places', () => {
    beforeEach(() => vi.clearAllMocks());
    it('scopes list and delete operations to the authenticated user', async () => {
        prisma.userSavedPlace.findMany.mockResolvedValue([]);
        await listSavedPlaces({ user: { id: 'u-1' } }, res());
        expect(prisma.userSavedPlace.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'u-1' } }));
        await removeSavedPlace({ user: { id: 'u-1' }, params: { id: 'place-1' } }, res());
        expect(prisma.userSavedPlace.deleteMany).toHaveBeenCalledWith({ where: { id: 'place-1', userId: 'u-1' } });
    });
    it('upserts one place per user and validates coordinates', async () => {
        prisma.userSavedPlace.upsert.mockResolvedValue({ id: 'saved-1' });
        await savePlace({ user: { id: 'u-1' }, body: { placeId: 'google-1', name: 'Lake', lat: 24.5, lng: 78.2 } }, res());
        expect(prisma.userSavedPlace.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId_placeId: { userId: 'u-1', placeId: 'google-1' } } }));
        await expect(savePlace({ user: { id: 'u-1' }, body: { placeId: 'x', name: 'Invalid', lat: 999 } }, res())).rejects.toMatchObject({ statusCode: 400 });
    });
});
