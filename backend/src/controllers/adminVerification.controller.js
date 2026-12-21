import { verificationCutoff } from '../utils/verificationRetention.js';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { notifyUser } from '../utils/notify.js';
import { logAdminAction } from '../utils/audit.js';
import { assertRoadVehicle, ROAD_TYPES } from '../utils/vehicleCategories.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { deletePrivateVerificationDocument } from '../utils/privateVerificationDocuments.js';

// GET /api/admin/verifications
export const listVerifications = async (req, res) => {
    const { status = 'PENDING' } = req.query;
    const parsePositiveInteger = (value, fallback, name) => {
        if (value === undefined) return fallback;
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed < 1) {
            throw new AppError(`${name} must be a positive integer.`, 400);
        }
        return parsed;
    };
    const page = parsePositiveInteger(req.query.page, 1, 'Page');
    const requestedLimit = parsePositiveInteger(req.query.limit, 20, 'Limit');
    const limit = Math.min(requestedLimit, 100);
    const normalizedStatus = String(status).toUpperCase();
    const allowedStatuses = new Set(['ALL', 'PENDING', 'VERIFIED', 'REJECTED', 'WITHDRAWN', 'EXPIRED']);
    if (!allowedStatuses.has(normalizedStatus)) throw new AppError('Invalid verification status.', 400);
    const where = normalizedStatus === 'ALL' ? {} : { status: normalizedStatus };
    const total = await prisma.verification.count({ where });
    const lastPage = Math.max(1, Math.ceil(total / limit));
    const skip = (page - 1) * limit;
    if (page > lastPage || !Number.isSafeInteger(skip)) {
        return res.set('Cache-Control', 'private, no-store').json({
            success: true, data: [], pagination: { page, limit, total },
        });
    }

    const verifications = await prisma.verification.findMany({
        where,
        include: {
            user: { select: { id: true, name: true, email: true, phoneNumber: true, role: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
    });

    const safeVerifications = verifications.map(({ id, userId, documentType, documentNumber, documentUrl, status, rejectionReason, verifiedAt, createdAt, user }) => ({
        id, userId, documentType, documentNumber: documentType === 'RC' ? documentNumber : null,
        documentUrl, status, rejectionReason, verifiedAt, createdAt, user,
    }));
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: safeVerifications, pagination: { page, limit, total } });
};

// PUT /api/admin/verifications/:id/approve
export const approveVerification = async (req, res) => {
    const verification = await prisma.verification.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be approved.', 409);
    if (verification.createdAt <= verificationCutoff()) throw new AppError('This submission has expired.', 409);
    let rcVehicle = null;
    if (verification.documentType === 'RC') {
        if (!verification.documentNumber?.trim()) throw new AppError('A registration number is required to approve an RC.', 409);
        rcVehicle = await prisma.vehicle.findFirst({
            where: { ownerId: verification.userId, licensePlate: verification.documentNumber, type: { in: ROAD_TYPES } },
            select: { id: true, images: true, ownerId: true, licensePlate: true },
        });
        if (!rcVehicle) throw new AppError('The vehicle record for this RC no longer exists.', 409);
        const latest = await latestVehicleRc(prisma, rcVehicle);
        if (latest?.id !== verification.id || latest.status !== 'PENDING') {
            throw new AppError('This RC is no longer current. Refresh the review queue.', 409);
        }
        if (!Array.isArray(rcVehicle.images) || rcVehicle.images.length < 3) {
            throw new AppError('This vehicle needs at least three clear photos before its RC can be approved.', 409);
        }
    }
    const updated = await prisma.$transaction(async (db) => {
        const decisionAt = new Date();
        const claimed = await db.verification.updateMany({
            where: { id: verification.id, status: 'PENDING' },
            data: { status: 'VERIFIED', verifiedAt: decisionAt, rejectionReason: null },
        });
        if (claimed.count !== 1) throw new AppError('This submission has already been reviewed. Refresh its status.', 409);
        if (rcVehicle) await db.vehicle.update({ where: { id: rcVehicle.id, ownerId: verification.userId, licensePlate: verification.documentNumber }, data: { isVerified: true, rcUrl: null } });
        await db.adminAuditLog.create({ data: {
            adminId: req.user?.id || null, action: 'KYC_APPROVE', targetType: 'VERIFICATION', targetId: verification.id,
            summary: `Approved ${verification.documentType}`,
            metadata: { userId: verification.userId },
        } });
        return { ...verification, status: 'VERIFIED', verifiedAt: decisionAt, rejectionReason: null };
    });
    try {
        if (await deletePrivateVerificationDocument(verification)) {
            await prisma.verification.updateMany({ where: { id: verification.id, status: 'VERIFIED' }, data: { documentUrl: null, digiLockerId: null } });
        } else console.warn('[KYC] Approved document deletion queued for retry.');
    } catch { console.warn('[KYC] Approved document cleanup queued for retry.'); }

    await notifyUser({
        userId: verification.userId,
        type: 'REQUEST_APPROVED',
        title: 'Verification approved',
        body: `Your ${verification.documentType} verification was approved. You can use verified features now.`,
        data: { verificationId: verification.id, documentType: verification.documentType },
    });

    res.json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, verifiedAt: updated.verifiedAt }, message: 'Verification approved.' });
};

// PUT /api/admin/verifications/:id/reject
export const rejectVerification = async (req, res) => {
    const { reason } = req.body;
    const verification = await prisma.verification.findUnique({ where: { id: req.params.id } });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be rejected.', 409);
    const updated = await prisma.$transaction(async (db) => {
        const rejectionReason = reason ? String(reason).slice(0, 300) : null;
        const claimed = await db.verification.updateMany({
            where: { id: verification.id, status: 'PENDING' },
            data: {
                status: 'REJECTED', verifiedAt: null,
                rejectionReason,
            },
        });
        if (claimed.count !== 1) throw new AppError('This submission has already been reviewed. Refresh its status.', 409);
        if (verification.documentType === 'RC' && verification.documentNumber) {
            const vehicles = await db.vehicle.findMany({
                where: { ownerId: verification.userId, licensePlate: verification.documentNumber },
                select: { id: true },
            });
            const vehicleIds = vehicles.map(({ id }) => id);
            if (vehicleIds.length) {
                await db.vehicle.updateMany({ where: { id: { in: vehicleIds } }, data: { isVerified: false, rcUrl: null } });
                await db.rentalListing.updateMany({ where: { vehicleId: { in: vehicleIds } }, data: { isActive: false } });
            }
        }
        await db.adminAuditLog.create({ data: {
            adminId: req.user?.id || null, action: 'KYC_REJECT', targetType: 'VERIFICATION', targetId: verification.id,
            summary: `Rejected ${verification.documentType}`,
            metadata: { userId: verification.userId },
        } });
        return { ...verification, status: 'REJECTED', rejectionReason };
    });
    try {
        if (await deletePrivateVerificationDocument(verification)) {
            await prisma.verification.updateMany({ where: { id: verification.id, status: 'REJECTED' }, data: { documentUrl: null, digiLockerId: null } });
        } else console.warn('[KYC] Rejected document deletion queued for retry.');
    } catch { console.warn('[KYC] Rejected document cleanup queued for retry.'); }

    await notifyUser({
        userId: verification.userId,
        type: 'REQUEST_REJECTED',
        title: 'Verification rejected',
        body: reason
            ? `Your ${verification.documentType} was rejected: ${reason}`
            : `Your ${verification.documentType} verification was rejected. Please resubmit.`,
        data: { verificationId: verification.id, documentType: verification.documentType, reason: reason || null },
    });

    res.json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, rejectionReason: updated.rejectionReason }, message: 'Verification rejected.' });
};

// GET /api/admin/verification-documents/:id — time-limited access after admin MFA.
export const getVerificationDocument = async (req, res) => {
    const record = await prisma.verification.findUnique({ where: { id: req.params.id } });
    const privateRef = String(record?.digiLockerId || '');
    if (!record || record.status !== 'PENDING' || record.createdAt <= verificationCutoff() || !privateRef.startsWith('cloudinary://') || !isCloudinaryConfigured()) {
        throw new AppError('Private document is unavailable. Ask the user to submit it again.', 404);
    }
    const publicId = privateRef.slice('cloudinary://'.length);
    const url = cloudinary.utils.private_download_url(publicId, 'jpg', {
        expires_at: Math.floor(Date.now() / 1000) + 60,
        resource_type: 'image',
        type: 'authenticated',
    });
    let image;
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error();
        image = Buffer.from(await response.arrayBuffer());
    } catch {
        // Storage errors can contain signed URLs.
        throw new AppError('Private document could not be retrieved.', 502);
    }
    await logAdminAction(req, {
        action: 'KYC_DOCUMENT_VIEW', targetType: 'VERIFICATION', targetId: record.id,
        summary: 'Accessed a private verification document.',
    });
    res.set('Cache-Control', 'private, no-store').type('image/jpeg').send(image);
};

// GET /api/admin/vehicles
export const listVehiclesForReview = async (req, res) => {
    const vehicles = await prisma.vehicle.findMany({
        where: { type: { in: ROAD_TYPES } },
        include: {
            owner: { select: { id: true, name: true, email: true, phoneNumber: true } },
            _count: { select: { listings: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
    });
    res.json({ success: true, data: vehicles });
};

async function latestVehicleRc(db, vehicle) {
    if (!vehicle.licensePlate?.trim()) return null;
    return db.verification.findFirst({
        where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true },
    });
}

// PUT /api/admin/vehicles/:id/verify
export const verifyVehicle = async (req, res) => {
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!vehicle) throw new AppError('Vehicle not found.', 404);
    assertRoadVehicle(vehicle);
    if (!Array.isArray(vehicle.images) || vehicle.images.length < 3) {
        throw new AppError('The host must add at least three vehicle photos before approval.', 409);
    }
    const updated = await prisma.$transaction(async (db) => {
        const rc = await latestVehicleRc(db, vehicle);
        if (rc?.status !== 'VERIFIED') throw new AppError('Approve the latest uploaded RC in document review first.', 409);
        return db.vehicle.update({
            where: { id: vehicle.id, ownerId: vehicle.ownerId, licensePlate: vehicle.licensePlate },
            data: { isVerified: true },
        });
    }, { isolationLevel: 'Serializable' });

    await notifyUser({
        userId: vehicle.ownerId,
        type: 'REQUEST_APPROVED',
        title: 'Vehicle verified',
        body: `${vehicle.make} ${vehicle.model} (${vehicle.licensePlate}) is verified. You can list it for rent.`,
        data: { vehicleId: vehicle.id },
    });

    await logAdminAction(req, {
        action: 'VEHICLE_VERIFY', targetType: 'VEHICLE', targetId: vehicle.id,
        summary: `Verified ${vehicle.make} ${vehicle.model} (${vehicle.licensePlate})`,
    });

    res.json({ success: true, data: updated });
};

// PUT /api/admin/vehicles/:id/reject
export const rejectVehicle = async (req, res) => {
    const { reason } = req.body;
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!vehicle) throw new AppError('Vehicle not found.', 404);
    assertRoadVehicle(vehicle);

    const updated = await prisma.$transaction(async (db) => {
        const rc = await latestVehicleRc(db, vehicle);
        if (rc?.status === 'PENDING') {
            throw new AppError('Reject the pending RC in document review so its private photo is deleted.', 409);
        }
        if (rc?.status === 'VERIFIED') {
            await db.verification.update({
                where: { id: rc.id, status: 'VERIFIED' },
                data: {
                    status: 'REJECTED', verifiedAt: null,
                    rejectionReason: reason ? String(reason).slice(0, 300) : null,
                },
            });
        }
        const record = await db.vehicle.update({
            where: { id: vehicle.id, ownerId: vehicle.ownerId, licensePlate: vehicle.licensePlate },
            data: { isVerified: false },
        });
        await db.rentalListing.updateMany({ where: { vehicleId: vehicle.id }, data: { isActive: false } });
        return record;
    }, { isolationLevel: 'Serializable' });

    await notifyUser({
        userId: vehicle.ownerId,
        type: 'REQUEST_REJECTED',
        title: 'Vehicle verification rejected',
        body: reason
            ? `${vehicle.make} ${vehicle.model} was rejected: ${reason}`
            : `${vehicle.make} ${vehicle.model} RC was rejected. Listings were deactivated.`,
        data: { vehicleId: vehicle.id, reason: reason || null },
    });

    await logAdminAction(req, {
        action: 'VEHICLE_REJECT', targetType: 'VEHICLE', targetId: vehicle.id,
        summary: `Rejected ${vehicle.make} ${vehicle.model} (${vehicle.licensePlate})${reason ? `: ${reason}` : ''}`,
    });

    res.json({ success: true, data: updated, message: 'Vehicle rejected and listings deactivated.' });
};
