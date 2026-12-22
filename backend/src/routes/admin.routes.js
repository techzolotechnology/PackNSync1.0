import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import { RC_UPLOAD_DIR } from '../middleware/rcUpload.middleware.js';
import { VERIFICATION_UPLOAD_DIR } from '../middleware/verificationUpload.middleware.js';
import { verificationAssetDownloadUrl } from '../utils/verificationAssets.js';
import { isCanonicalUuid } from '../utils/identifiers.js';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { notifyUser } from '../utils/notify.js';
import { creditWallet } from '../utils/wallet.js';
import { returnPromo } from '../utils/promoGrants.js';
import { cancelEarningForBooking } from '../utils/hostEarnings.js';
import { deleteUserAccount } from '../utils/deleteUser.js';
import { logAdminAction } from '../utils/audit.js';
import { getPremiumBannerPricing, setPremiumBannerPrice } from '../utils/premiumBannerPricing.js';
import { adminOpsRouter } from './adminOps.routes.js';
import { adminSecurityRouter } from './adminSecurity.routes.js';
import { adminMoneyRouter } from './adminMoney.routes.js';
import { adminReportsRouter } from './adminReports.routes.js';
import { adminContentRouter } from './adminContent.routes.js';
import { adminBlogRouter } from './blog.routes.js';
import { adminOffersRouter } from './adminOffers.routes.js';
import { aviationAdminRouter } from './aviation.routes.js';
import { adminBusinessRouter } from './rentalBusiness.routes.js';
import { adminInspectionsRouter } from './adminInspections.routes.js';
import { requireAdminMfa } from '../middleware/adminMfa.middleware.js';
import { readWebsiteGrowth } from './websiteGrowth.routes.js';
import {
    listVerifications,
    approveVerification,
    rejectVerification,
    listVehiclesForReview,
    verifyVehicle,
    rejectVehicle,
} from '../controllers/adminVerification.controller.js';

export const adminRouter = Router();

const ROLES = ['USER', 'ADMIN'];
const BOOKING_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'PAID'];
const TRIP_STATUSES = ['DRAFT', 'OPEN', 'FULL', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];
const MEMBER_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'LEFT'];

adminRouter.use(authenticate, authorize('ADMIN'));

// Two-factor enrollment/verification is reachable without a 2FA session;
// every other admin route requires one.
adminRouter.use('/2fa', adminSecurityRouter);
adminRouter.use(requireAdminMfa);
adminRouter.get('/website-growth', readWebsiteGrowth);

adminRouter.get('/waitlist', async (req, res) => {
    const page = Math.max(1, Math.min(10000, Math.floor(Number(req.query.page) || 1)));
    const limit = 50;
    const [signups, total] = await Promise.all([
        prisma.waitlistSignup.findMany({ orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
        prisma.waitlistSignup.count(),
    ]);
    await logAdminAction(req, { action: 'WAITLIST_VIEW', targetType: 'WAITLIST', targetId: 'signups', summary: 'Viewed waitlist signups.' });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { signups, page, pages: Math.max(1, Math.ceil(total / limit)), total } });
});

const aiChatContactSelect = {
    id: true, userId: true, kind: true, displayName: true, phoneNumber: true, updatedAt: true,
};

adminRouter.post('/ai-chats/search', async (req, res) => {
    const search = typeof req.body?.search === 'string' ? req.body.search.trim().slice(0, 80) : '';
    const page = Math.max(1, Math.min(10000, Math.floor(Number(req.body?.page) || 1)));
    const limit = 25;
    const where = {
        NOT: { messages: { equals: [] } },
        ...(search && {
            OR: [
                { displayName: { contains: search, mode: 'insensitive' } },
                { phoneNumber: { contains: search.replace(/[\s()-]/g, '') || search } },
            ],
        }),
    };
    const [chats, count] = await Promise.all([
        prisma.exploreAiChat.findMany({
            where, select: aiChatContactSelect, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * limit, take: limit,
        }),
        prisma.exploreAiChat.count({ where }),
    ]);
    res.set('Cache-Control', 'no-store').json({ success: true, data: { chats, page, pages: Math.max(1, Math.ceil(count / limit)) } });
});

adminRouter.get('/ai-chats/:id', async (req, res) => {
    const chat = await prisma.exploreAiChat.findUnique({
        where: { id: req.params.id }, select: { ...aiChatContactSelect, messages: true },
    });
    if (!chat) throw new AppError('AI chat not found.', 404);
    await logAdminAction(req, {
        action: 'AI_CHAT_VIEW',
        targetType: 'AI_CHAT',
        targetId: chat.id,
        summary: 'Viewed a saved AI chat.',
    });
    res.set('Cache-Control', 'no-store').json({ success: true, data: chat });
});


// Overview, user 360°, wallet ops, audit log, earnings, reports, moderation
adminRouter.use(adminOpsRouter);
adminRouter.use(adminMoneyRouter);
adminRouter.use(adminReportsRouter);
adminRouter.use(adminContentRouter);
adminRouter.use(adminBlogRouter);
adminRouter.use(adminOffersRouter);
adminRouter.use(aviationAdminRouter);
adminRouter.use(adminInspectionsRouter);
adminRouter.use(adminBusinessRouter);

adminRouter.put('/pricing/premium-banner', async (req, res) => {
    const price = Number(req.body?.price);
    if (!Number.isInteger(price) || price < 1 || price > 1_000_000) {
        throw new AppError('Enter a whole-number price between ₹1 and ₹10,00,000.', 400);
    }

    const previous = await getPremiumBannerPricing();
    const data = await setPremiumBannerPrice(price);
    await logAdminAction(req, {
        action: 'PREMIUM_BANNER_PRICE_UPDATE',
        targetType: 'PRICING',
        targetId: 'premium_banner_price_inr',
        summary: `Premium banner price changed from ₹${previous.price} to ₹${price}.`,
        metadata: { previousPrice: previous.price, price },
    });
    res.json({ success: true, data });
});

// GET /api/admin/stats
adminRouter.get('/stats', async (_req, res) => {
    const [
        userCount,
        bannedCount,
        tripCount,
        paymentTotal,
        pendingVerifications,
        rideCount,
        rentalCount,
        activeListings,
        pendingBookings,
        openTrips,
        tripOrganizers,
        vehicleHosts,
        pendingJoins,
        pendingWithdrawals,
        openReports,
    ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { isBanned: true } }),
        prisma.trip.count(),
        prisma.payment.aggregate({ _sum: { amount: true }, where: { status: 'succeeded' } }),
        prisma.verification.count({ where: { status: 'PENDING' } }),
        prisma.rideBooking.count(),
        prisma.rentalBooking.count(),
        prisma.rentalListing.count({ where: { isActive: true } }),
        prisma.rentalBooking.count({ where: { status: 'PENDING' } }),
        prisma.trip.count({ where: { status: 'OPEN' } }),
        prisma.trip.findMany({ select: { organizerId: true }, distinct: ['organizerId'] }).then((r) => r.length),
        prisma.rentalListing.findMany({ select: { hostId: true }, distinct: ['hostId'] }).then((r) => r.length),
        prisma.tripMember.count({ where: { status: 'PENDING' } }),
        prisma.walletTransaction.count({ where: { type: 'WITHDRAW', status: 'PENDING' } }),
        prisma.report.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
    ]);

    res.json({
        success: true,
        data: {
            users: userCount,
            bannedUsers: bannedCount,
            trips: tripCount,
            openTrips,
            tripOrganizers,
            vehicleHosts,
            pendingJoins,
            revenue: paymentTotal._sum.amount || 0,
            pendingVerifications,
            rides: rideCount,
            rentals: rentalCount,
            activeListings,
            pendingBookings,
            pendingWithdrawals,
            openReports,
        },
    });
});

// GET /api/admin/users
adminRouter.get('/users', async (req, res) => {
    const { page = 1, limit = 20, search } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const where = search
        ? {
            OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { phoneNumber: { contains: search, mode: 'insensitive' } },
            ],
        }
        : {};

    const [users, total] = await Promise.all([
        prisma.user.findMany({
            where,
            select: {
                id: true,
                name: true,
                email: true,
                phoneNumber: true,
                role: true,
                isBanned: true,
                banReason: true,
                avatarUrl: true,
                createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: Number(limit),
        }),
        prisma.user.count({ where }),
    ]);

    res.json({ success: true, data: users, pagination: { page: Number(page), total } });
});

// PUT /api/admin/users/:id/role
adminRouter.put('/users/:id/role', async (req, res) => {
    const { role } = req.body;
    if (!ROLES.includes(role)) throw new AppError(`Role must be one of: ${ROLES.join(', ')}`, 400);
    if (req.params.id === req.user.id && role !== 'ADMIN') {
        throw new AppError('You cannot remove your own admin role.', 400);
    }

    const user = await prisma.user.update({
        where: { id: req.params.id },
        data: { role },
        select: { id: true, name: true, role: true, isBanned: true },
    });

    await notifyUser({
        userId: user.id,
        type: 'SYSTEM',
        title: 'Role updated',
        body: `An admin set your role to ${role}.`,
        data: { role },
    });

    await logAdminAction(req, {
        action: 'USER_ROLE', targetType: 'USER', targetId: user.id,
        summary: `Set role of ${user.name} to ${role}`, metadata: { role },
    });

    res.json({ success: true, data: user });
});

// PUT /api/admin/users/:id/ban
adminRouter.put('/users/:id/ban', async (req, res) => {
    const { isBanned, banReason } = req.body;
    if (typeof isBanned !== 'boolean') throw new AppError('isBanned must be true or false.', 400);
    if (req.params.id === req.user.id) throw new AppError('You cannot ban yourself.', 400);

    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw new AppError('User not found.', 404);
    if (target.role === 'ADMIN' && isBanned) {
        throw new AppError('Cannot ban another admin.', 400);
    }

    const user = await prisma.user.update({
        where: { id: req.params.id },
        data: {
            isBanned,
            banReason: isBanned ? (banReason?.trim() || 'Policy violation') : null,
            refreshToken: isBanned ? null : target.refreshToken,
            hostRefreshToken: isBanned ? null : target.hostRefreshToken,
        },
        select: { id: true, name: true, role: true, isBanned: true, banReason: true },
    });

    if (isBanned) {
        await notifyUser({
            userId: user.id,
            type: 'SYSTEM',
            title: 'Account suspended',
            body: user.banReason || 'Your account has been suspended.',
            data: { isBanned: true },
        });
    } else {
        await notifyUser({
            userId: user.id,
            type: 'SYSTEM',
            title: 'Account restored',
            body: 'Your account suspension has been lifted. You can use PickAndSync again.',
            data: { isBanned: false },
        });
    }

    await logAdminAction(req, {
        action: isBanned ? 'USER_BAN' : 'USER_UNBAN', targetType: 'USER', targetId: user.id,
        summary: isBanned ? `Banned ${user.name}: ${user.banReason}` : `Unbanned ${user.name}`,
    });

    res.json({ success: true, data: user });
});

// DELETE /api/admin/users/:id
adminRouter.delete('/users/:id', async (req, res) => {
    if (req.params.id === req.user.id) throw new AppError('You cannot delete your own account.', 400);
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw new AppError('User not found.', 404);
    if (target.role === 'ADMIN') throw new AppError('Cannot delete another admin.', 400);

    await deleteUserAccount(req.params.id);
    await logAdminAction(req, {
        action: 'USER_DELETE', targetType: 'USER', targetId: target.id,
        summary: `Deleted account ${target.name} (${target.email || target.phoneNumber || 'no contact'})`,
    });
    res.json({ success: true, message: 'User deleted.' });
});

// GET /api/admin/trips
adminRouter.get('/trips', async (req, res) => {
    const { page = 1, limit = 30, status, search } = req.query;
    const skip = (Number(page) - 1) * Number(limit);
    const where = {};
    if (status) where.status = String(status).toUpperCase();
    if (search) {
        where.OR = [
            { title: { contains: search, mode: 'insensitive' } },
            { destination: { contains: search, mode: 'insensitive' } },
        ];
    }

    const [trips, total] = await Promise.all([
        prisma.trip.findMany({
            where,
            include: {
                organizer: { select: { id: true, name: true, email: true, isBanned: true } },
                members: {
                    include: { user: { select: { id: true, name: true, email: true } } },
                    orderBy: { joinedAt: 'asc' },
                },
                _count: { select: { members: true } },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: Number(limit),
        }),
        prisma.trip.count({ where }),
    ]);
    res.json({ success: true, data: trips, pagination: { page: Number(page), total } });
});

// GET /api/admin/hosts — trip organizers + vehicle hosts
adminRouter.get('/hosts', async (_req, res) => {
    const [tripHosts, vehicleHosts] = await Promise.all([
        prisma.user.findMany({
            where: { organizedTrips: { some: {} } },
            select: {
                id: true,
                name: true,
                email: true,
                phoneNumber: true,
                role: true,
                isBanned: true,
                _count: { select: { organizedTrips: true } },
            },
            orderBy: { name: 'asc' },
            take: 100,
        }),
        prisma.user.findMany({
            where: { rentalListings: { some: {} } },
            select: {
                id: true,
                name: true,
                email: true,
                phoneNumber: true,
                role: true,
                isBanned: true,
                _count: { select: { rentalListings: true, vehicles: true } },
            },
            orderBy: { name: 'asc' },
            take: 100,
        }),
    ]);

    res.json({
        success: true,
        data: {
            tripOrganizers: tripHosts,
            vehicleHosts,
        },
    });
});

// PATCH /api/admin/trips/:id — status / visibility control
adminRouter.patch('/trips/:id', async (req, res) => {
    const { status, isPublic, title, description } = req.body;
    const trip = await prisma.trip.findUnique({ where: { id: req.params.id } });
    if (!trip) throw new AppError('Trip not found.', 404);

    const data = {};
    if (status !== undefined) {
        if (!TRIP_STATUSES.includes(status)) {
            throw new AppError(`Status must be one of: ${TRIP_STATUSES.join(', ')}`, 400);
        }
        data.status = status;
    }
    if (isPublic !== undefined) data.isPublic = Boolean(isPublic);
    if (title !== undefined) {
        const clean = String(title).trim();
        if (clean.length < 3) throw new AppError('Title must be at least 3 characters.', 400);
        data.title = clean.slice(0, 120);
    }
    if (description !== undefined) data.description = String(description).trim().slice(0, 4000) || null;
    if (!Object.keys(data).length) throw new AppError('Nothing to update.', 400);

    const updated = await prisma.trip.update({ where: { id: trip.id }, data });

    await notifyUser({
        userId: trip.organizerId,
        type: 'TRIP_UPDATE',
        title: 'Trip updated by admin',
        body: `Admin updated “${trip.title}”${data.status ? ` → ${data.status}` : ''}${data.isPublic !== undefined ? ` (${data.isPublic ? 'public' : 'private'})` : ''}.`,
        data: { tripId: trip.id, ...data },
    });

    await logAdminAction(req, {
        action: 'TRIP_UPDATE', targetType: 'TRIP', targetId: trip.id,
        summary: `Updated trip “${trip.title}”`, metadata: data,
    });

    res.json({ success: true, data: updated });
});

// PUT /api/admin/trips/:id/members/:userId — manage joiners
adminRouter.put('/trips/:id/members/:userId', async (req, res) => {
    const { status } = req.body;
    if (!MEMBER_STATUSES.includes(status)) {
        throw new AppError(`Status must be one of: ${MEMBER_STATUSES.join(', ')}`, 400);
    }

    const trip = await prisma.trip.findUnique({ where: { id: req.params.id } });
    if (!trip) throw new AppError('Trip not found.', 404);
    if (req.params.userId === trip.organizerId) {
        throw new AppError('Cannot change organizer membership this way.', 400);
    }

    const member = await prisma.tripMember.update({
        where: { tripId_userId: { tripId: trip.id, userId: req.params.userId } },
        data: { status },
        include: { user: { select: { id: true, name: true } } },
    });

    await notifyUser({
        userId: req.params.userId,
        type: 'TRIP_UPDATE',
        title: 'Trip membership updated',
        body: `Admin set your status on “${trip.title}” to ${status}.`,
        data: { tripId: trip.id, status },
    });

    await logAdminAction(req, {
        action: 'TRIP_MEMBER', targetType: 'TRIP', targetId: trip.id,
        summary: `Set ${member.user?.name || req.params.userId} to ${status} on “${trip.title}”`,
        metadata: { userId: req.params.userId, status },
    });

    res.json({ success: true, data: member });
});

// DELETE /api/admin/trips/:id
adminRouter.delete('/trips/:id', async (req, res) => {
    const trip = await prisma.trip.findUnique({
        where: { id: req.params.id },
        include: { members: { where: { status: 'APPROVED' }, select: { userId: true } } },
    });
    if (!trip) throw new AppError('Trip not found.', 404);

    const notifyIds = new Set([trip.organizerId, ...trip.members.map((m) => m.userId)]);
    await prisma.$transaction([
        prisma.payment.updateMany({ where: { tripId: trip.id }, data: { tripId: null } }),
        prisma.trip.delete({ where: { id: req.params.id } }),
    ]);
    await logAdminAction(req, {
        action: 'TRIP_DELETE', targetType: 'TRIP', targetId: trip.id,
        summary: `Deleted trip “${trip.title}”`,
    });

    await Promise.all(
        [...notifyIds].map((userId) =>
            notifyUser({
                userId,
                type: 'SYSTEM',
                title: 'Trip removed',
                body: `An admin removed the trip “${trip.title}”.`,
                data: { tripId: trip.id },
            })
        )
    );

    res.json({ success: true, message: 'Trip deleted.' });
});

// GET /api/admin/rentals/listings
adminRouter.get('/rentals/listings', async (req, res) => {
    const listings = await prisma.rentalListing.findMany({
        include: {
            vehicle: true,
            host: { select: { id: true, name: true, email: true } },
            _count: { select: { bookings: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    res.json({ success: true, data: listings });
});

// PATCH /api/admin/rentals/listings/:id
adminRouter.patch('/rentals/listings/:id', async (req, res) => {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') throw new AppError('isActive must be true or false.', 400);

    const listing = await prisma.rentalListing.findUnique({
        where: { id: req.params.id },
        include: { vehicle: true },
    });
    if (!listing) throw new AppError('Listing not found.', 404);

    const updated = await prisma.rentalListing.update({
        where: { id: listing.id },
        data: { isActive },
    });

    await notifyUser({
        userId: listing.hostId,
        type: 'SYSTEM',
        title: isActive ? 'Listing reactivated' : 'Listing deactivated',
        body: isActive
            ? `Your listing for ${listing.vehicle.make} ${listing.vehicle.model} is active again.`
            : `An admin deactivated your listing for ${listing.vehicle.make} ${listing.vehicle.model}.`,
        data: { listingId: listing.id },
    });

    await logAdminAction(req, {
        action: isActive ? 'LISTING_ACTIVATE' : 'LISTING_DEACTIVATE', targetType: 'LISTING', targetId: listing.id,
        summary: `${isActive ? 'Activated' : 'Deactivated'} listing ${listing.vehicle.make} ${listing.vehicle.model}`,
    });

    res.json({ success: true, data: updated });
});

// GET /api/admin/rentals/bookings
adminRouter.get('/rentals/bookings', async (req, res) => {
    const { status } = req.query;
    const where = status ? { status: String(status).toUpperCase() } : {};
    const bookings = await prisma.rentalBooking.findMany({
        where,
        include: {
            renter: { select: { id: true, name: true, email: true } },
            listing: {
                include: {
                    vehicle: true,
                    host: { select: { id: true, name: true, email: true } },
                },
            },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    res.json({ success: true, data: bookings });
});

// PATCH /api/admin/rentals/bookings/:id
adminRouter.patch('/rentals/bookings/:id', async (req, res) => {
    const { status } = req.body;
    if (!BOOKING_STATUSES.includes(status)) {
        throw new AppError(`Status must be one of: ${BOOKING_STATUSES.join(', ')}`, 400);
    }

    const booking = await prisma.rentalBooking.findUnique({
        where: { id: req.params.id },
        include: { listing: { include: { vehicle: true } } },
    });
    if (!booking) throw new AppError('Booking not found.', 404);
    if (status === booking.status) throw new AppError(`Booking is already ${status}.`, 400);
    // Money states only move through real payments/refunds, never by override.
    if (status === 'PAID') {
        throw new AppError('A booking becomes PAID only when the renter pays. It cannot be forced.', 400);
    }
    if (booking.status === 'PAID') {
        throw new AppError('This booking is paid. Refund it from Money → Payments to cancel it, so the renter gets their money back.', 400);
    }

    const updated = await prisma.rentalBooking.update({
        where: { id: booking.id },
        data: { status },
        include: {
            renter: { select: { id: true, name: true } },
            listing: { include: { vehicle: true, host: { select: { id: true, name: true } } } },
        },
    });

    const label = `${booking.listing.vehicle.make} ${booking.listing.vehicle.model}`;
    await Promise.all([
        notifyUser({
            userId: booking.renterId,
            type: 'SYSTEM',
            title: 'Booking updated by admin',
            body: `Your booking for ${label} is now ${status}.`,
            data: { bookingId: booking.id, status },
        }),
        notifyUser({
            userId: booking.listing.hostId,
            type: 'SYSTEM',
            title: 'Booking updated by admin',
            body: `Booking for ${label} is now ${status}.`,
            data: { bookingId: booking.id, status },
        }),
    ]);

    await logAdminAction(req, {
        action: 'BOOKING_STATUS', targetType: 'BOOKING', targetId: booking.id,
        summary: `Changed booking for ${label} from ${booking.status} to ${status}`,
        metadata: { from: booking.status, to: status },
    });

    res.json({ success: true, data: updated });
});

// GET /api/admin/payments
adminRouter.get('/payments', async (req, res) => {
    const { status } = req.query;
    const where = status ? { status: String(status) } : {};
    const payments = await prisma.payment.findMany({
        where,
        include: {
            user: { select: { id: true, name: true, email: true } },
            trip: { select: { id: true, title: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    res.json({ success: true, data: payments });
});

// POST /api/admin/payments/:id/refund
adminRouter.post('/payments/:id/refund', async (req, res) => {
    const payment = await prisma.payment.findUnique({ where: { id: req.params.id } });
    if (!payment) throw new AppError('Payment not found.', 404);
    if (payment.status === 'refunded') throw new AppError('Payment already refunded.', 400);
    if (payment.status !== 'succeeded') {
        throw new AppError('Only succeeded payments can be refunded.', 400);
    }

    // Wallet-funded payments are refunded back to the wallet; the matching
    // PAID booking is cancelled. Claiming the payment row first (succeeded ->
    // refunded) makes concurrent refund clicks a no-op.
    const walletTxId = String(payment.stripePaymentId || '').match(/^wallet_(.+)$/)?.[1] || null;
    const spendTx = walletTxId
        ? await prisma.walletTransaction.findUnique({ where: { id: walletTxId } })
        : null;
    const bookingId = spendTx?.metadata?.bookingId || null;

    let earningOutcome = null;
    const updated = await prisma.$transaction(async (tx) => {
        const claimed = await tx.payment.updateMany({
            where: { id: payment.id, status: 'succeeded' },
            data: { status: 'refunded' },
        });
        if (claimed.count === 0) throw new AppError('Payment already refunded.', 409);

        if (spendTx) {
            // Promo credit used on the booking goes back as promo credit, so a
            // refund can never turn referral rewards into withdrawable cash.
            const promoUsed = Math.min(Number(spendTx.metadata?.promoUsed) || 0, payment.amount);
            const cashPart = payment.amount - promoUsed;
            if (cashPart > 0) {
                await creditWallet({
                    userId: payment.userId,
                    amount: cashPart,
                    type: 'REFUND',
                    referenceId: `refund_${payment.id}`,
                    description: 'Refund by admin',
                    provider: 'INTERNAL',
                    metadata: { paymentId: payment.id, bookingId },
                    tx,
                });
            }
            if (promoUsed > 0) {
                // Back to the same credit blocks (and their expiry dates) it came from.
                await returnPromo(tx, {
                    userId: payment.userId,
                    amount: promoUsed,
                    grants: spendTx.metadata?.promoGrants,
                    referenceId: `refund_promo_${payment.id}`,
                    description: 'Promo credit returned (refund)',
                    metadata: { paymentId: payment.id, bookingId },
                });
            }
        }
        if (bookingId) {
            await tx.rentalBooking.updateMany({
                where: { id: bookingId, status: 'PAID' },
                data: { status: 'CANCELLED' },
            });
            earningOutcome = await cancelEarningForBooking(bookingId, tx);
            // A refunded booking gives the offer use back.
            await tx.offerRedemption.deleteMany({ where: { bookingId } });
        }

        return tx.payment.findUnique({
            where: { id: payment.id },
            include: { user: { select: { id: true, name: true } } },
        });
    });

    if (bookingId) {
        const booking = await prisma.rentalBooking.findUnique({
            where: { id: bookingId },
            include: { listing: { include: { vehicle: true } } },
        });
        if (booking) {
            await notifyUser({
                userId: booking.listing.hostId,
                type: 'SYSTEM',
                title: 'Booking cancelled after refund',
                body: `Admin refunded payment for ${booking.listing.vehicle.make} ${booking.listing.vehicle.model}.`,
                data: { bookingId: booking.id, paymentId: payment.id },
            });
        }
    }

    await notifyUser({
        userId: payment.userId,
        type: 'PAYMENT_RECEIVED',
        title: 'Payment refunded',
        body: `₹${Number(payment.amount).toLocaleString()} was refunded by an admin.`,
        data: { paymentId: payment.id },
    });

    await logAdminAction(req, {
        action: 'PAYMENT_REFUND', targetType: 'PAYMENT', targetId: payment.id,
        summary: `Refunded ₹${Number(payment.amount).toLocaleString('en-IN')} to ${updated.user?.name || payment.userId}`,
        metadata: { amount: payment.amount, bookingId, hostEarningAlreadyReleased: Boolean(earningOutcome?.alreadyReleased) },
    });

    res.json({
        success: true,
        data: updated,
        message: earningOutcome?.alreadyReleased
            ? `Payment refunded. Note: the host was already paid ₹${earningOutcome.earning.amount.toLocaleString('en-IN')} for this booking — recover it from the host.`
            : 'Payment refunded.',
    });
});

// GET /api/admin/rc-files/:filename — RC documents are not publicly served
adminRouter.get('/rc-files/:filename', async (req, res) => {
    const filename = path.basename(String(req.params.filename || ''));
    const filePath = path.join(RC_UPLOAD_DIR, filename);
    if (!filename || !fs.existsSync(filePath)) throw new AppError('File not found.', 404);
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(filePath);
});

adminRouter.get('/verification-files/:filename', async (req, res) => {
    const filename = String(req.params.filename || '');
    if (!/^\d+_[a-f0-9]{32}\.jpg$/.test(filename)) throw new AppError('File not found.', 404);
    const filePath = path.join(VERIFICATION_UPLOAD_DIR, filename);
    if (!filename || !fs.existsSync(filePath)) throw new AppError('File not found.', 404);
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(filePath);
});

// GET /api/admin/verifications/:id/assets/:side — MFA-gated, short-lived private download
adminRouter.get('/verifications/:id/assets/:side', async (req, res) => {
    const { id, side } = req.params;
    if (!isCanonicalUuid(id) || !/^(FRONT|BACK|VEHICLE_[1-8])$/.test(side)) {
        throw new AppError('Document not found.', 404);
    }
    const asset = await prisma.verificationAsset.findFirst({ where: { verificationId: id, side } });
    if (!asset) throw new AppError('Document not found.', 404);
    await logAdminAction(req, {
        action: 'KYC_ASSET_VIEW', targetType: 'VERIFICATION', targetId: id,
        summary: `Viewed private KYC ${side.toLowerCase().replace('_', ' ')} image.`,
    });

    const localPrefix = 'local-verification:';
    if (asset.storageKey.startsWith(localPrefix)) {
        const filename = asset.storageKey.slice(localPrefix.length);
        if (!/^\d+_[a-f0-9]{32}\.jpg$/.test(filename)) throw new AppError('Document not found.', 404);
        const filePath = path.join(VERIFICATION_UPLOAD_DIR, filename);
        if (!fs.existsSync(filePath)) throw new AppError('Document file is unavailable.', 404);
        res.set('Cache-Control', 'private, no-store');
        res.type('image/jpeg');
        return res.sendFile(filePath);
    }

    const url = verificationAssetDownloadUrl(asset.storageKey);
    if (!url) throw new AppError('Private document storage is unavailable.', 503);
    res.set('Cache-Control', 'private, no-store');
    res.redirect(302, url);
});

// KYC + vehicles
adminRouter.get('/verifications', listVerifications);
adminRouter.put('/verifications/:id/approve', approveVerification);
adminRouter.put('/verifications/:id/reject', rejectVerification);
adminRouter.get('/vehicles', listVehiclesForReview);
adminRouter.put('/vehicles/:id/verify', verifyVehicle);
adminRouter.put('/vehicles/:id/reject', rejectVehicle);
