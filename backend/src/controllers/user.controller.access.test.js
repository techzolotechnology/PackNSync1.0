import { beforeEach, describe, expect, it, vi } from 'vitest';

const { db, deleteUserAccount } = vi.hoisted(() => ({
    db: {
        user: { findUnique: vi.fn(), update: vi.fn() },
        tripMember: { findMany: vi.fn() },
    },
    deleteUserAccount: vi.fn(),
}));

vi.mock('../utils/prisma.js', () => ({ prisma: db }));
vi.mock('../utils/verificationHelpers.js', () => ({
    getUserVerificationState: vi.fn(async () => ({ isFullyVerified: false })),
}));
vi.mock('../utils/deleteUser.js', () => ({ deleteUserAccount }));
vi.mock('../utils/jwt.js', () => ({ clearCookies: vi.fn() }));
vi.mock('../utils/referrals.js', () => ({ ensureReferralCode: vi.fn(), frontendBase: vi.fn(), referralRewardAmount: vi.fn() }));
vi.mock('../utils/premiumAccess.js', () => ({ premiumAccess: vi.fn(() => ({ isPremium: false })) }));
vi.mock('../utils/cloudinary.js', () => ({ cloudinary: {}, isCloudinaryConfigured: () => false }));
vi.mock('../utils/publicUrl.js', () => ({ publicFileUrl: vi.fn() }));

import { deleteUser, getUserById, getUserTrips, updateUser } from './user.controller.js';

const ownerId = '11aa2222-3333-4444-8555-666677778888';
const otherId = '22bb3333-4444-4555-8666-777788889999';
const response = () => ({ json: vi.fn() });

describe('user controller access boundaries', () => {
    beforeEach(() => vi.clearAllMocks());

    it('does not expose contact or emergency details in another user’s public profile', async () => {
        db.user.findUnique.mockResolvedValue({
            id: otherId,
            name: 'Traveler',
            email: 'traveler@example.test',
            phoneNumber: '+911234567890',
            emergencyContact: '+919876543210',
            premiumSubscription: null,
            _count: { memberships: 0, organizedTrips: 0, vehicles: 0, rentalListings: 0 },
        });
        const res = response();

        await getUserById({ params: { id: otherId }, user: { id: ownerId, role: 'USER' } }, res);

        const { data } = res.json.mock.calls[0][0];
        expect(data.email).toBeUndefined();
        expect(data.phoneNumber).toBeUndefined();
        expect(data.emergencyContact).toBeUndefined();
    });

    it('returns private contact details only to the profile owner', async () => {
        db.user.findUnique.mockResolvedValue({
            id: ownerId,
            email: 'owner@example.test',
            phoneNumber: '+911234567890',
            emergencyContact: '+919876543210',
            premiumSubscription: null,
            _count: { memberships: 0, organizedTrips: 0, vehicles: 0, rentalListings: 0 },
        });
        const res = response();

        await getUserById({ params: { id: ownerId }, user: { id: ownerId, role: 'USER' } }, res);

        expect(res.json.mock.calls[0][0].data).toMatchObject({
            email: 'owner@example.test',
            phoneNumber: '+911234567890',
            emergencyContact: '+919876543210',
        });
    });

    it('blocks a signed-in user from changing or deleting another account', async () => {
        const req = { params: { id: otherId }, user: { id: ownerId, role: 'USER' }, body: { name: 'Changed' } };

        await expect(updateUser(req, response())).rejects.toMatchObject({ statusCode: 403 });
        await expect(deleteUser(req, response())).rejects.toMatchObject({ statusCode: 403 });

        expect(db.user.update).not.toHaveBeenCalled();
        expect(deleteUserAccount).not.toHaveBeenCalled();
    });

    it('filters another user’s trip history to public trips only', async () => {
        db.tripMember.findMany.mockResolvedValue([]);

        await getUserTrips({ params: { id: otherId }, user: { id: ownerId, role: 'USER' } }, response());

        expect(db.tripMember.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: otherId, status: 'APPROVED', trip: { isPublic: true } },
        }));
    });

    it('allows owners and admins to view complete approved trip history', async () => {
        db.tripMember.findMany.mockResolvedValue([]);

        await getUserTrips({ params: { id: ownerId }, user: { id: ownerId, role: 'USER' } }, response());
        expect(db.tripMember.findMany.mock.calls[0][0].where).toEqual({ userId: ownerId, status: 'APPROVED' });

        await getUserTrips({ params: { id: otherId }, user: { id: ownerId, role: 'ADMIN' } }, response());
        expect(db.tripMember.findMany.mock.calls[1][0].where).toEqual({ userId: otherId, status: 'APPROVED' });
    });
});
