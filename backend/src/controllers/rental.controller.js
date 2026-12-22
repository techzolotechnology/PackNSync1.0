import { rentalLocationFilter } from '../utils/rentalLocationFilter.js';
import { assertBusinessApproved, publicBusinessSelect } from '../utils/rentalBusiness.js';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import {
    assertFullyVerified,
    assertDriverVerified,
    assertPolicyAccepted,
    assertVehicleVerified,
} from '../utils/verificationHelpers.js';
import {
    sendRentalBookingRequestMail,
    sendRentalBookingDecisionMail,
} from '../utils/bookingEmail.js';
import { notifyUser } from '../utils/notify.js';
import { findSuggestedCars } from '../utils/carSuggestions.js';
import { averageRating } from './driverReview.controller.js';
import { debitWallet } from '../utils/wallet.js';
import { resolveListingMarket } from '../utils/markets.js';
import { grantReferralRewards } from '../utils/referrals.js';
import { platformFeePercent, priceWithFee, hostShareOf, round2 } from '../utils/commission.js';
import { bestDiscountFor, describeDiscount } from '../utils/offers.js';
import { createEarningForBooking } from '../utils/hostEarnings.js';
import { listingChanges } from './hostListing.controller.js';
import { assertRoadVehicle, ROAD_TYPES } from '../utils/vehicleCategories.js';
import { lockVehicleVerification } from '../utils/vehicleVerificationLock.js';
import { publicVehicleSelect } from '../utils/publicVehicle.js';

// GET /api/rentals/suggestions — cars matched to trip dates / destination / seats
export const getCarSuggestions = async (req, res) => {
    const { destination, startDate, endDate, seats, limit } = req.query;
    const result = await findSuggestedCars(prisma, {
        destination,
        startDate,
        endDate,
        seats,
        limit,
        excludeHostId: req.user?.id || null,
    });
    res.json({ success: true, data: result.suggestions, meta: result.meta });
};

// POST /api/rentals/listings
export const createListing = async (req, res) => {
    await assertFullyVerified(req.user.id);
    await assertPolicyAccepted(req.user.id, 'LISTING_TERMS');

    assertBusinessApproved(await prisma.rentalBusinessProfile.findUnique({ where: { userId: req.user.id } }));
    const { vehicleId, pricePerDay, location, description, availableFrom, availableTo, country } = req.body;
    const market = resolveListingMarket(country);
    if (!vehicleId || !pricePerDay || !location || !availableFrom || !availableTo) {
        throw new AppError('Vehicle, price, location, and availability dates are required.', 400);
    }
    const checked = listingChanges({ pricePerDay, location, description: description ?? '', availableFrom, availableTo }, {});

    // Verify vehicle ownership
    const listing = await prisma.$transaction(async (tx) => {
        await lockVehicleVerification(tx, vehicleId);
        const vehicle = await tx.vehicle.findUnique({ where: { id: vehicleId } });
        if (!vehicle) throw new AppError('Vehicle not found.', 404);
        if (vehicle.ownerId !== req.user.id) throw new AppError('Only the vehicle owner can create a listing.', 403);
        assertRoadVehicle(vehicle);
        await assertVehicleVerified(vehicle);
        return tx.rentalListing.create({
            data: {
                vehicleId,
                hostId: req.user.id,
                pricePerDay: checked.pricePerDay,
                country: market.country,
                currency: market.currency,
                location: checked.location,
                description: checked.description,
                availableFrom: checked.availableFrom,
                availableTo: checked.availableTo,
            },
            include: { vehicle: true },
        });
    });

    res.status(201).json({ success: true, data: listing });
};

/** Date-only strings (YYYY-MM-DD) from the UI are midnight UTC; listing
 *  windows are often noon. Compare whole calendar days so "available today"
 *  is not filtered out of a same-day search. */
const startOfUtcDay = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0));
};
const endOfUtcDay = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
};

// GET /api/rentals/listings
export const getListings = async (req, res) => {
    const { location, minPrice, maxPrice, type, kind, startDate, endDate, fuelType, country } = req.query;

    const where = {
        isActive: true,
        vehicle: { type: { in: ROAD_TYPES } },
        OR: [
            { host: { businessProfile: { is: null } } },
            { host: { businessProfile: { is: { hostType: 'INDIVIDUAL' } } } },
            { host: { businessProfile: { is: { hostType: 'RENTAL_SHOP', status: 'APPROVED' } } } },
        ],
    };
    if (country) where.country = String(country).trim().toUpperCase();
    if (typeof location === 'string' && location.trim()) {
        where.AND = [rentalLocationFilter(location.trim())];
    }
    if (minPrice || maxPrice) {
        where.pricePerDay = {};
        if (minPrice) where.pricePerDay.gte = Number(minPrice);
        if (maxPrice) where.pricePerDay.lte = Number(maxPrice);
    }

    const kindNorm = String(kind || '').trim().toLowerCase();
    const typeNorm = String(type || '').trim().toUpperCase();
    if (kindNorm === 'bike' || kindNorm === 'bikes' || typeNorm === 'TWO_WHEELER') {
        where.vehicle = { ...(where.vehicle || {}), type: { in: ['BIKE', 'SCOOTER'] } };
    } else if (kindNorm === 'car' || kindNorm === 'cars') {
        where.vehicle = { ...(where.vehicle || {}), type: 'CAR' };
    } else if (typeNorm) {
        if (typeNorm.split(',').some((t) => !ROAD_TYPES.includes(t.trim()))) throw new AppError('Use the helicopter charter directory for aircraft enquiries.', 400);
        if (typeNorm.includes(',')) {
            const types = typeNorm.split(',').map((t) => t.trim()).filter(Boolean);
            where.vehicle = { ...(where.vehicle || {}), type: { in: types } };
        } else {
            where.vehicle = { ...(where.vehicle || {}), type: typeNorm };
        }
    }

    if (fuelType) {
        where.vehicle = { ...(where.vehicle || {}), fuelType: { equals: String(fuelType).trim(), mode: 'insensitive' } };
    }

    if (startDate) {
        const end = endOfUtcDay(startDate);
        if (end) where.availableFrom = { lte: end };
    }
    if (endDate) {
        const start = startOfUtcDay(endDate);
        if (start) where.availableTo = { gte: start };
    }

    const listings = await prisma.rentalListing.findMany({
        where,
        include: {
            vehicle: { select: publicVehicleSelect },
            host: { select: { id: true, name: true, avatarUrl: true, businessProfile: { select: publicBusinessSelect } } },
        },
        orderBy: { pricePerDay: 'asc' },
    });

    const hostIds = [...new Set(listings.map((l) => l.hostId))];
    const reviews = hostIds.length
        ? await prisma.driverReview.findMany({
            where: { driverId: { in: hostIds } },
            select: { driverId: true, rating: true },
        })
        : [];

    const byHost = new Map();
    for (const r of reviews) {
        if (!byHost.has(r.driverId)) byHost.set(r.driverId, []);
        byHost.get(r.driverId).push(r);
    }

    const data = listings.map((listing) => {
        const hostReviews = byHost.get(listing.hostId) || [];
        return {
            ...listing,
            host: {
                ...listing.host,
                averageRating: averageRating(hostReviews),
                reviewCount: hostReviews.length,
            },
        };
    });

    res.json({ success: true, data, meta: { platformFeePercent: platformFeePercent() } });
};

// GET /api/rentals/listings/:id
export const getListingById = async (req, res) => {
    const listing = await prisma.rentalListing.findUnique({
        where: { id: req.params.id },
        include: {
            vehicle: { select: publicVehicleSelect },
            host: { select: { id: true, name: true, avatarUrl: true, bio: true, businessProfile: { select: publicBusinessSelect } } },
        },
    });
    if (!listing) throw new AppError('Listing not found.', 404);
    assertRoadVehicle(listing.vehicle);
    res.json({ success: true, data: listing });
};

// POST /api/rentals/bookings
export const bookRental = async (req, res) => {
    await assertFullyVerified(req.user.id);
    await assertDriverVerified(req.user.id);
    await assertPolicyAccepted(req.user.id, 'RENTAL_TERMS');

    const { listingId, startDate, endDate } = req.body;

    const listing = await prisma.rentalListing.findUnique({
        where: { id: listingId },
        include: { vehicle: true },
    });
    if (!listing) throw new AppError('Listing not found.', 404);
    assertRoadVehicle(listing.vehicle);
    assertBusinessApproved(await prisma.rentalBusinessProfile.findUnique({ where: { userId: listing.hostId } }));
    if (!listing.isActive) throw new AppError('Listing is no longer active.', 400);

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        throw new AppError('Valid start and end dates are required.', 400);
    }
    const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
    if (days <= 0) throw new AppError('End date must be after start date.', 400);
    // Compare calendar days so a listing available "today at noon" still books for today.
    if (
        startOfUtcDay(listing.availableFrom) > startOfUtcDay(start)
        || startOfUtcDay(listing.availableTo) < startOfUtcDay(end)
    ) {
        throw new AppError('Selected dates are outside this vehicle availability window.', 400);
    }
    if (listing.hostId === req.user.id) {
        throw new AppError('You cannot book your own vehicle listing.', 400);
    }

    // The host gets their full price; PickAndSync's commission is added on top.
    const { hostAmount, platformFee, totalPrice } = priceWithFee(listing.pricePerDay * days);

    // Serialize bookings per listing with a transaction-scoped advisory lock so
    // two simultaneous requests cannot both pass the overlap check.
    const booking = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${listingId}))`;

        // A host may have paused or edited this listing while the request waited for the lock.
        const currentListing = await tx.rentalListing.findUnique({ where: { id: listingId }, include: { vehicle: true } });
        if (!currentListing || !currentListing.isActive
            || currentListing.pricePerDay !== listing.pricePerDay
            || +new Date(currentListing.availableFrom) !== +new Date(listing.availableFrom)
            || +new Date(currentListing.availableTo) !== +new Date(listing.availableTo)) {
            throw new AppError('This listing changed. Refresh it and request your dates again.', 409);
        }
        await lockVehicleVerification(tx, currentListing.vehicleId);
        const currentVehicle = await tx.vehicle.findUnique({ where: { id: currentListing.vehicleId } });
        assertRoadVehicle(currentVehicle);
        await assertVehicleVerified(currentVehicle);

        const overlappingBooking = await tx.rentalBooking.findFirst({
            where: {
                listingId,
                status: { in: ['PENDING', 'CONFIRMED', 'PAID'] },
                startDate: { lt: end },
                endDate: { gt: start },
            },
        });
        if (overlappingBooking) {
            throw new AppError('This vehicle already has a booking request for the selected dates.', 409);
        }

        return tx.rentalBooking.create({
            data: {
                listingId,
                renterId: req.user.id,
                startDate: start,
                endDate: end,
                totalPrice,
                hostAmount,
                platformFee,
                status: 'PENDING',
            },
        });
    });

    // Notify host
    const io = req.app.get('io');
    io?.to(`user:${listing.hostId}`).emit('rental_booking_received', {
        bookingId: booking.id,
        listingTitle: `${listing.vehicle.make} ${listing.vehicle.model}`,
        renterName: req.user.name,
    });

    const vehicleLabel = `${listing.vehicle.make} ${listing.vehicle.model}`;
    const dateFmt = (d) => new Date(d).toLocaleDateString('en-IN');
    const emailFields = {
        vehicleLabel,
        location: listing.location,
        startDate: dateFmt(start),
        endDate: dateFmt(end),
        totalPrice,
    };

    try {
        const [renter, host] = await Promise.all([
            prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true, name: true } }),
            prisma.user.findUnique({ where: { id: listing.hostId }, select: { email: true, name: true } }),
        ]);

        await Promise.all([
            sendRentalBookingRequestMail({
                to: renter?.email,
                subject: `Rental request sent — ${vehicleLabel}`,
                ...emailFields,
                renterName: renter?.name || req.user.name,
                hostName: host?.name || 'Host',
                isHost: false,
            }),
            sendRentalBookingRequestMail({
                to: host?.email,
                subject: `New rental request — ${vehicleLabel}`,
                ...emailFields,
                totalPrice: hostAmount,
                renterName: renter?.name || req.user.name,
                hostName: host?.name || 'Host',
                isHost: true,
            }),
        ]);
    } catch (err) {
        console.error('[Rental booking email]', err.message);
    }

    await notifyUser({
        userId: listing.hostId,
        type: 'SYSTEM',
        title: 'New rental booking request',
        body: `${req.user.name} requested ${vehicleLabel} (${dateFmt(start)} – ${dateFmt(end)}).`,
        data: { bookingId: booking.id, listingId: listing.id },
    });
    await notifyUser({
        userId: req.user.id,
        type: 'SYSTEM',
        title: 'Booking request sent',
        body: `Your request for ${vehicleLabel} is pending host confirmation.`,
        data: { bookingId: booking.id },
    });

    res.status(201).json({
        success: true,
        data: booking,
        pricing: { hostAmount, platformFee, totalPrice, platformFeePercent: platformFeePercent() },
    });
};

// PATCH /api/rentals/bookings/:id/cancel — renter cancels
export const cancelBooking = async (req, res) => {
    const booking = await prisma.rentalBooking.findUnique({
        where: { id: req.params.id },
        include: {
            listing: { include: { vehicle: true, host: { select: { id: true, name: true } } } },
        },
    });
    if (!booking) throw new AppError('Booking not found.', 404);
    if (booking.renterId !== req.user.id) throw new AppError('Only the renter can cancel this booking.', 403);
    if (!['PENDING', 'CONFIRMED'].includes(booking.status)) {
        throw new AppError(`Cannot cancel a booking with status ${booking.status}.`, 400);
    }

    const cancelled = await prisma.rentalBooking.updateMany({
        where: { id: booking.id, status: { in: ['PENDING', 'CONFIRMED'] } },
        data: { status: 'CANCELLED' },
    });
    if (!cancelled.count) throw new AppError('This booking changed. Refresh it before trying again.', 409);

    const updated = await prisma.rentalBooking.findUnique({
        where: { id: booking.id },
        include: {
            listing: { include: { vehicle: true, host: { select: { id: true, name: true } } } },
        },
    });

    const label = `${booking.listing.vehicle.make} ${booking.listing.vehicle.model}`;
    await notifyUser({
        userId: booking.listing.hostId,
        type: 'SYSTEM',
        title: 'Booking cancelled',
        body: `${req.user.name} cancelled their request for ${label}.`,
        data: { bookingId: booking.id },
    });
    await notifyUser({
        userId: req.user.id,
        type: 'SYSTEM',
        title: 'Booking cancelled',
        body: `You cancelled ${label}.`,
        data: { bookingId: booking.id },
    });

    res.json({ success: true, data: updated });
};

// PATCH /api/rentals/bookings/:id/respond — host confirm/reject
export const respondToBooking = async (req, res) => {
    const { status } = req.body; // CONFIRMED | REJECTED
    if (!['CONFIRMED', 'REJECTED'].includes(status)) {
        throw new AppError('Status must be CONFIRMED or REJECTED.', 400);
    }

    const booking = await prisma.rentalBooking.findUnique({
        where: { id: req.params.id },
        include: { listing: { include: { vehicle: true } } },
    });
    if (!booking) throw new AppError('Booking not found.', 404);
    if (booking.listing.hostId !== req.user.id && req.user.role !== 'ADMIN') {
        throw new AppError('Only the host can respond to this booking.', 403);
    }
    if (booking.status !== 'PENDING') {
        throw new AppError('Only pending bookings can be confirmed or rejected.', 400);
    }

    const claimed = await prisma.rentalBooking.updateMany({
        where: { id: booking.id, status: 'PENDING' },
        data: { status },
    });
    if (!claimed.count) throw new AppError('This request was already handled. Refresh your bookings.', 409);

    const updated = await prisma.rentalBooking.findUnique({
        where: { id: booking.id },
        include: {
            listing: { include: { vehicle: true, host: { select: { id: true, name: true } } } },
            renter: { select: { id: true, name: true, email: true } },
        },
    });

    const label = `${booking.listing.vehicle.make} ${booking.listing.vehicle.model}`;
    const confirmed = status === 'CONFIRMED';
    const dateFmt = (d) => new Date(d).toLocaleDateString('en-IN');

    try {
        await sendRentalBookingDecisionMail({
            to: updated.renter?.email,
            subject: confirmed
                ? `Booking confirmed — ${label}`
                : `Booking declined — ${label}`,
            renterName: updated.renter?.name || 'there',
            vehicleLabel: label,
            location: booking.listing.location,
            startDate: dateFmt(booking.startDate),
            endDate: dateFmt(booking.endDate),
            totalPrice: booking.totalPrice,
            confirmed,
        });
    } catch (err) {
        console.error('[Rental decision email]', err.message);
    }

    await notifyUser({
        userId: booking.renterId,
        type: confirmed ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED',
        title: confirmed ? 'Booking confirmed' : 'Booking declined',
        body: confirmed
            ? `Host confirmed ${label}. You can pay now from My Bookings.`
            : `Host declined your request for ${label}.`,
        data: { bookingId: booking.id },
    });

    res.json({ success: true, data: updated });
};

// POST /api/rentals/bookings/:id/pay — traveler settles rental payment from the wallet
export const payBooking = async (req, res) => {
    const booking = await prisma.rentalBooking.findUnique({
        where: { id: req.params.id },
        include: { listing: { include: { vehicle: true } } },
    });
    if (!booking) throw new AppError('Booking not found.', 404);
    assertRoadVehicle(booking.listing.vehicle);
    if (booking.renterId !== req.user.id) throw new AppError('Only the renter can pay for this booking.', 403);
    if (booking.status !== 'CONFIRMED') {
        throw new AppError('Pay after the host confirms your booking.', 400);
    }

    const total = Number(booking.totalPrice);
    const method = String(req.body?.method || 'wallet').toLowerCase();
    if (method !== 'wallet') {
        throw new AppError('Unsupported payment method. Pay from your wallet.', 400);
    }
    // The wallet holds INR only; other markets need their own payment provider.
    if ((booking.listing.currency || 'INR') !== 'INR') {
        throw new AppError(`Payments in ${booking.listing.currency} are not supported yet.`, 400);
    }
    const label = `${booking.listing.vehicle.make} ${booking.listing.vehicle.model}`;
    // What the renter saw on the Pay button; if an offer changed since, we stop instead of charging something else.
    const expected = req.body?.expectedAmount === undefined ? null : Number(req.body.expectedAmount);

    // Claim the booking (CONFIRMED -> PAID) and debit the wallet in one
    // transaction: concurrent pay requests can only charge once, and a failed
    // debit rolls the status back.
    let amount = total;
    let applied = null;
    try {
        await prisma.$transaction(async (tx) => {
            const claimed = await tx.rentalBooking.updateMany({
                where: { id: booking.id, renterId: req.user.id, status: 'CONFIRMED' },
                data: { status: 'PAID' },
            });
            if (claimed.count === 0) {
                throw new AppError('This booking is no longer awaiting payment.', 409);
            }

            // The best offer is decided here, inside the payment, never taken from the client.
            applied = await bestDiscountFor({ userId: req.user.id, amount: total, vehicleType: booking.listing.vehicle.type }, tx);
            const discount = applied?.discount || 0;
            amount = round2(total - discount);
            if (expected !== null && Number.isFinite(expected) && Math.abs(expected - amount) > 0.009) {
                throw new AppError('The price changed since you opened this page. Please check the amount and pay again.', 409);
            }

            const spend = await debitWallet({
                userId: req.user.id,
                amount,
                type: 'SPEND',
                status: 'SUCCESS',
                referenceId: `rental_${booking.id}`,
                description: applied ? `Rental: ${label} (offer: ${applied.offer.title})` : `Rental: ${label}`,
                provider: 'INTERNAL',
                metadata: { bookingId: booking.id, ...(applied ? { offerId: applied.offer.id, discount } : {}) },
                tx,
            });
            await tx.payment.create({
                data: {
                    userId: req.user.id,
                    stripePaymentId: `wallet_${spend.transaction.id}`,
                    amount,
                    currency: 'inr',
                    status: 'succeeded',
                },
            });
            if (applied) {
                // (offerId, userId, seq) is unique, so two payments racing for the last use cannot both get it.
                await tx.offerRedemption.create({
                    data: { offerId: applied.offer.id, userId: req.user.id, bookingId: booking.id, seq: applied.seq, amount: discount },
                });
                await tx.rentalBooking.update({ where: { id: booking.id }, data: { discountAmount: discount } });
            }
            await createEarningForBooking(tx, { ...booking, discountAmount: discount });
        });
    } catch (err) {
        if (err?.code === 'P2002' && applied) {
            throw new AppError('That offer was just used on another booking. Please check the amount and pay again.', 409);
        }
        throw err;
    }

    const updated = await prisma.rentalBooking.findUnique({
        where: { id: booking.id },
        include: {
            listing: { include: { vehicle: true, host: { select: { id: true, name: true } } } },
        },
    });

    try {
        await grantReferralRewards(req.user.id);
    } catch (err) {
        // A reward failure must never fail a completed payment.
        console.error('[referral reward]', err.message || err);
    }

    await notifyUser({
        userId: booking.listing.hostId,
        type: 'PAYMENT_RECEIVED',
        title: 'Rental payment received',
        body: `${req.user.name} paid for ${label}. Your earnings of ₹${hostShareOf(booking).toLocaleString('en-IN')} become withdrawable after the trip ends.`,
        data: { bookingId: booking.id },
    });
    await notifyUser({
        userId: req.user.id,
        type: 'PAYMENT_RECEIVED',
        title: 'Payment successful',
        body: `You paid ₹${amount.toLocaleString('en-IN')} for ${label}${method === 'wallet' ? ' from your wallet' : ''}${applied ? ` (₹${applied.discount.toLocaleString('en-IN')} off with “${applied.offer.title}”)` : ''}.`,
        data: { bookingId: booking.id },
    });

    res.json({ success: true, data: updated, paid: true, method, amount, discount: applied?.discount || 0 });
};

// GET /api/rentals/bookings/:id/quote — what the renter will pay now, after any offer
export const quoteBooking = async (req, res) => {
    const booking = await prisma.rentalBooking.findUnique({
        where: { id: req.params.id },
        include: { listing: { include: { vehicle: true } } },
    });
    if (!booking || booking.renterId !== req.user.id) throw new AppError('Booking not found.', 404);
    assertRoadVehicle(booking.listing.vehicle);

    const total = Number(booking.totalPrice);
    const best = booking.status === 'CONFIRMED'
        ? await bestDiscountFor({ userId: req.user.id, amount: total, vehicleType: booking.listing.vehicle.type })
        : null;
    const discount = best?.discount || 0;
    res.json({
        success: true,
        data: {
            total,
            discount,
            payable: round2(total - discount),
            offer: best ? { id: best.offer.id, title: best.offer.title, summary: describeDiscount(best.offer) } : null,
        },
    });
};

// GET /api/rentals/bookings/my
export const getMyBookings = async (req, res) => {
    const bookings = await prisma.rentalBooking.findMany({
        where: { renterId: req.user.id },
        include: {
            listing: {
                include: { vehicle: true, host: { select: { id: true, name: true } } },
            },
            driverReview: true,
        },
        orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: bookings });
};

// GET /api/rentals/bookings/host
export const getHostBookings = async (req, res) => {
    const bookings = await prisma.rentalBooking.findMany({
        where: {
            listing: { hostId: req.user.id },
        },
        include: {
            renter: { select: { id: true, name: true, email: true, avatarUrl: true, businessProfile: { select: publicBusinessSelect } } },
            listing: {
                include: {
                    vehicle: true,
                },
            },
        },
        orderBy: { createdAt: 'desc' },
    });

    res.json({ success: true, data: bookings });
};

// GET /api/rentals/earnings/my — host earnings summary
export const getMyEarnings = async (req, res) => {
    const earnings = await prisma.hostEarning.findMany({
        where: { hostId: req.user.id },
        include: {
            booking: {
                select: {
                    id: true, startDate: true, endDate: true, totalPrice: true,
                    listing: { select: { vehicle: { select: { make: true, model: true } } } },
                },
            },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    const totals = await prisma.hostEarning.groupBy({
        by: ['status'], where: { hostId: req.user.id }, _sum: { amount: true },
    });
    const sum = (statuses) => totals.filter((row) => statuses.includes(row.status)).reduce((total, row) => total + (row._sum.amount || 0), 0);
    res.json({
        success: true,
        data: {
            upcoming: sum(['PENDING']),
            onHold: sum(['ON_HOLD']),
            released: sum(['RELEASED']),
            earnings,
        },
    });
};
