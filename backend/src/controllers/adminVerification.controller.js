import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { notifyUser } from '../utils/notify.js';
import { logAdminAction } from '../utils/audit.js';
import { assertRoadVehicle, ROAD_TYPES } from '../utils/vehicleCategories.js';
import { removeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';

async function destroyPrivateDocument(record) {
    if (String(record.digiLockerId || '').startsWith('cloudinary://')) {
        if (!isCloudinaryConfigured()) return false;
        try {
            const result = await cloudinary.uploader.destroy(record.digiLockerId.slice('cloudinary://'.length), {
                resource_type: 'image', type: 'authenticated',
            });
            return result.result === 'ok' || result.result === 'not found';
        } catch (error) {
            console.error('[KYC] Private document deletion failed:', error.name);
            return false;
        }
    } else {
        if (!record.documentUrl && !record.digiLockerId) return true;
        return removeVerificationUpload(record.documentUrl);
    }
}

// GET /api/admin/verifications
export const listVerifications = async (req, res) => {
    const { status = 'PENDING', page = 1, limit = 20 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const where = status === 'ALL' ? {} : { status: String(status).toUpperCase() };

    const [verifications, total] = await Promise.all([
        prisma.verification.findMany({
            where,
            include: {
                user: { select: { id: true, name: true, email: true, phoneNumber: true, role: true } },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: Number(limit),
        }),
        prisma.verification.count({ where }),
    ]);

    const safeVerifications = verifications.map(({ id, userId, documentType, documentNumber, documentUrl, status, rejectionReason, verifiedAt, createdAt, user }) => ({
        id, userId, documentType, documentNumber: documentType === 'RC' ? documentNumber : null,
        documentUrl, status, rejectionReason, verifiedAt, createdAt, user,
    }));
    res.set('Cache-Control', 'private, no-store').json({ success: true, data: safeVerifications, pagination: { page: Number(page), total } });
};

// PUT /api/admin/verifications/:id/approve
export const approveVerification = async (req, res) => {
    const verification = await prisma.verification.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be approved.', 409);
    let rcVehicle = null;
    if (verification.documentType === 'RC' && verification.documentNumber) {
        rcVehicle = await prisma.vehicle.findFirst({
            where: { ownerId: verification.userId, licensePlate: verification.documentNumber, type: { in: ROAD_TYPES } },
            select: { id: true, images: true },
        });
        if (!rcVehicle) throw new AppError('The vehicle record for this RC no longer exists.', 409);
        if (!Array.isArray(rcVehicle.images) || rcVehicle.images.length < 3) {
            throw new AppError('This vehicle needs at least three clear photos before its RC can be approved.', 409);
        }
    }
    if (!(await destroyPrivateDocument(verification))) throw new AppError('The private document could not be securely deleted, so no approval was recorded. Retry after storage is available.', 503);

    const updated = await prisma.$transaction(async (db) => {
        const record = await db.verification.update({
            where: { id: verification.id, status: 'PENDING' },
            data: { status: 'VERIFIED', verifiedAt: new Date(), rejectionReason: null, documentUrl: null, digiLockerId: null },
        });
        if (rcVehicle) await db.vehicle.update({ where: { id: rcVehicle.id }, data: { isVerified: true, rcUrl: null } });
        return record;
    });

    await notifyUser({
        userId: verification.userId,
        type: 'REQUEST_APPROVED',
        title: 'Verification approved',
        body: `Your ${verification.documentType} verification was approved. You can use verified features now.`,
        data: { verificationId: verification.id, documentType: verification.documentType },
    });

    await logAdminAction(req, {
        action: 'KYC_APPROVE', targetType: 'VERIFICATION', targetId: verification.id,
        summary: `Approved ${verification.documentType} for ${verification.user?.name || verification.userId}`,
    });

    res.json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, verifiedAt: updated.verifiedAt }, message: 'Verification approved.' });
};

// PUT /api/admin/verifications/:id/reject
export const rejectVerification = async (req, res) => {
    const { reason } = req.body;
    const verification = await prisma.verification.findUnique({ where: { id: req.params.id } });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be rejected.', 409);
    if (!(await destroyPrivateDocument(verification))) throw new AppError('The private document could not be securely deleted, so no rejection was recorded. Retry after storage is available.', 503);

    const updated = await prisma.$transaction(async (db) => {
        const record = await db.verification.update({
            where: { id: verification.id, status: 'PENDING' },
            data: {
                status: 'REJECTED', verifiedAt: null,
                rejectionReason: reason ? String(reason).slice(0, 300) : null,
                documentUrl: null, digiLockerId: null,
            },
        });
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
        return record;
    });

    await notifyUser({
        userId: verification.userId,
        type: 'REQUEST_REJECTED',
        title: 'Verification rejected',
        body: reason
            ? `Your ${verification.documentType} was rejected: ${reason}`
            : `Your ${verification.documentType} verification was rejected. Please resubmit.`,
        data: { verificationId: verification.id, documentType: verification.documentType, reason: reason || null },
    });

    await logAdminAction(req, {
        action: 'KYC_REJECT', targetType: 'VERIFICATION', targetId: updated.id,
        summary: `Rejected ${updated.documentType}${reason ? `: ${reason}` : ''}`,
        metadata: { userId: updated.userId, reason: reason || null },
    });

    res.json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, rejectionReason: updated.rejectionReason }, message: 'Verification rejected.' });
};

// GET /api/admin/verification-documents/:id — time-limited access after admin MFA.
export const getVerificationDocument = async (req, res) => {
    const record = await prisma.verification.findUnique({ where: { id: req.params.id } });
    const privateRef = String(record?.digiLockerId || '');
    if (!record || record.status !== 'PENDING' || !privateRef.startsWith('cloudinary://') || !isCloudinaryConfigured()) {
        throw new AppError('Private document is unavailable. Ask the user to submit it again.', 404);
    }
    const publicId = privateRef.slice('cloudinary://'.length);
    const url = cloudinary.utils.private_download_url(publicId, 'jpg', {
        expires_at: Math.floor(Date.now() / 1000) + 60,
        resource_type: 'image',
        type: 'authenticated',
    });
    const response = await fetch(url);
    if (!response.ok) throw new AppError('Private document could not be retrieved.', 502);
    const image = Buffer.from(await response.arrayBuffer());
    await logAdminAction(req, {
        action: 'KYC_DOCUMENT_VIEW', targetType: 'VERIFICATION', targetId: record.id,
        summary: `Viewed ${record.documentType} document for user ${record.userId}.`,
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

// PUT /api/admin/vehicles/:id/verify
export const verifyVehicle = async (req, res) => {
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!vehicle) throw new AppError('Vehicle not found.', 404);
    assertRoadVehicle(vehicle);
    if (!Array.isArray(vehicle.images) || vehicle.images.length < 3) {
        throw new AppError('The host must add at least three vehicle photos before approval.', 409);
    }
    const rc = await prisma.verification.findFirst({
        where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate, status: 'VERIFIED' },
        orderBy: { createdAt: 'desc' },
    });
    if (!rc) throw new AppError('Approve the uploaded vehicle RC before approving this vehicle.', 409);

    const updated = await prisma.vehicle.update({
        where: { id: vehicle.id },
        data: { isVerified: true },
    });

    if (vehicle.licensePlate) {
        const existing = await prisma.verification.findFirst({
            where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate },
            orderBy: { createdAt: 'desc' },
        });
        if (existing && existing.status !== 'VERIFIED') {
            await prisma.verification.update({
                where: { id: existing.id },
                data: { status: 'VERIFIED', verifiedAt: new Date(), rejectionReason: null },
            });
        }
    }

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

    const updated = await prisma.vehicle.update({
        where: { id: vehicle.id },
        data: { isVerified: false },
    });

    // Deactivate listings for unverified vehicles
    await prisma.rentalListing.updateMany({
        where: { vehicleId: vehicle.id },
        data: { isActive: false },
    });

    if (vehicle.licensePlate) {
        const existing = await prisma.verification.findFirst({
            where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate },
            orderBy: { createdAt: 'desc' },
        });
        if (existing && existing.status !== 'REJECTED') {
            await prisma.verification.update({
                where: { id: existing.id },
                data: {
                    status: 'REJECTED',
                    verifiedAt: null,
                    rejectionReason: reason ? String(reason).slice(0, 300) : null,
                },
            });
        }
    }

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
