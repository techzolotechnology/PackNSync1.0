import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { notifyUser } from '../utils/notify.js';
import { logAdminAction } from '../utils/audit.js';
import { assertRoadVehicle, ROAD_TYPES } from '../utils/vehicleCategories.js';
import { removeVerificationUpload } from '../middleware/verificationUpload.middleware.js';
import { deleteVerificationAsset } from '../utils/verificationAssets.js';
import { lockVehicleVerification } from '../utils/vehicleVerificationLock.js';
import { isCanonicalUuid } from '../utils/identifiers.js';

async function purgeReviewedAssets(verificationId, assets) {
    const results = await Promise.allSettled(assets.map((asset) => deleteVerificationAsset(asset.storageKey)));
    const removedIds = assets.filter((_asset, index) => results[index].status === 'fulfilled').map((asset) => asset.id);
    if (removedIds.length) await prisma.verificationAsset.deleteMany({ where: { verificationId, id: { in: removedIds } } });
    if (removedIds.length !== assets.length) console.error('[KYC] Private document cleanup will be retried.');
}

// GET /api/admin/verifications
export const listVerifications = async (req, res) => {
    const reviewed = await prisma.verification.findMany({
        where: { status: { in: ['VERIFIED', 'REJECTED'] }, assets: { some: {} } },
        select: { id: true, assets: true },
        take: 100,
    });
    for (const record of reviewed) await purgeReviewedAssets(record.id, record.assets);
    const { status = 'PENDING', page = 1, limit = 20 } = req.query;
    const skip = (Number(page) - 1) * Number(limit);

    const where = status === 'ALL' ? {} : { status: String(status).toUpperCase() };

    const [verifications, total] = await Promise.all([
        prisma.verification.findMany({
            where,
            select: {
                id: true, userId: true, documentType: true, documentNumber: true, status: true,
                rejectionReason: true, verifiedAt: true, createdAt: true,
                user: { select: { id: true, name: true, email: true, phoneNumber: true, role: true } },
                assets: { select: { side: true, mimeType: true, byteSize: true, createdAt: true }, orderBy: { side: 'asc' } },
            },
            orderBy: { createdAt: 'desc' },
            skip,
            take: Number(limit),
        }),
        prisma.verification.count({ where }),
    ]);

    res.set('Cache-Control', 'private, no-store').json({
        success: true,
        data: verifications.map((record) => ({
            ...record,
            documentNumber: record.documentType === 'RC' ? record.documentNumber : null,
        })),
        pagination: { page: Number(page), total },
    });
};

// PUT /api/admin/verifications/:id/approve
export const approveVerification = async (req, res) => {
    if (!isCanonicalUuid(req.params.id)) throw new AppError('Verification not found.', 404);
    const verification = await prisma.verification.findUnique({
        where: { id: req.params.id },
        include: { user: true },
    });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be approved.', 409);
    const assets = await prisma.verificationAsset.findMany({ where: { verificationId: verification.id } });
    const sides = new Set(assets.map((asset) => asset.side));
    if (!sides.has('FRONT') || !sides.has('BACK')) {
        throw new AppError('This submission is missing the document front or back. Ask the user to resubmit.', 409);
    }
    if (verification.documentType === 'RC' && [1, 2, 3].some((n) => !sides.has(`VEHICLE_${n}`))) {
        throw new AppError('This submission is missing required vehicle photos. Ask the host to resubmit.', 409);
    }
    const updated = await prisma.$transaction(async (tx) => {
        let vehicle = null;
        if (verification.documentType === 'RC') {
            if (!verification.documentNumber) throw new AppError('This RC submission is missing its vehicle reference.', 409);
            vehicle = await tx.vehicle.findFirst({
                where: { ownerId: verification.userId, licensePlate: verification.documentNumber, type: { in: ROAD_TYPES } },
            });
            if (!vehicle) throw new AppError('The vehicle for this RC submission no longer exists. Ask the host to resubmit.', 409);
            await lockVehicleVerification(tx, vehicle.id);
        }
        const changed = await tx.verification.updateMany({
            where: { id: verification.id, status: 'PENDING' },
            data: { status: 'VERIFIED', verifiedAt: new Date(), rejectionReason: null },
        });
        if (!changed.count) throw new AppError('This verification has already been reviewed.', 409);
        if (vehicle) {
            await tx.vehicle.update({ where: { id: vehicle.id }, data: { isVerified: true } });
        }
        return tx.verification.findUnique({ where: { id: verification.id } });
    });
    removeVerificationUpload(verification.documentUrl);
    await purgeReviewedAssets(verification.id, assets);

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

    res.set('Cache-Control', 'private, no-store').json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, verifiedAt: updated.verifiedAt }, message: 'Verification approved.' });
};

// PUT /api/admin/verifications/:id/reject
export const rejectVerification = async (req, res) => {
    if (!isCanonicalUuid(req.params.id)) throw new AppError('Verification not found.', 404);
    const { reason } = req.body;
    const verification = await prisma.verification.findUnique({ where: { id: req.params.id } });
    if (!verification) throw new AppError('Verification not found.', 404);
    if (verification.status !== 'PENDING') throw new AppError('Only pending documents can be rejected.', 409);
    const assets = await prisma.verificationAsset.findMany({ where: { verificationId: verification.id } });
    const updated = await prisma.$transaction(async (tx) => {
        let vehicle = null;
        if (verification.documentType === 'RC' && verification.documentNumber) {
            vehicle = await tx.vehicle.findFirst({
                where: { ownerId: verification.userId, licensePlate: verification.documentNumber, type: { in: ROAD_TYPES } },
            });
            if (vehicle) await lockVehicleVerification(tx, vehicle.id);
        }
        const changed = await tx.verification.updateMany({
            where: { id: verification.id, status: 'PENDING' },
            data: { status: 'REJECTED', verifiedAt: null, rejectionReason: reason ? String(reason).slice(0, 300) : null },
        });
        if (!changed.count) throw new AppError('This verification has already been reviewed.', 409);
        if (vehicle) {
            await tx.vehicle.update({ where: { id: vehicle.id }, data: { isVerified: false } });
            await tx.rentalListing.updateMany({ where: { vehicleId: vehicle.id }, data: { isActive: false } });
        }
        return tx.verification.findUnique({ where: { id: verification.id } });
    });
    removeVerificationUpload(verification.documentUrl);
    await purgeReviewedAssets(verification.id, assets);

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

    res.set('Cache-Control', 'private, no-store').json({ success: true, data: { id: updated.id, documentType: updated.documentType, status: updated.status, rejectionReason: updated.rejectionReason }, message: 'Verification rejected.' });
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
    if (!isCanonicalUuid(req.params.id)) throw new AppError('Vehicle not found.', 404);
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!vehicle) throw new AppError('Vehicle not found.', 404);
    assertRoadVehicle(vehicle);
    const verification = await prisma.verification.findFirst({
        where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate, status: 'PENDING' },
        include: { assets: { select: { side: true } } },
        orderBy: { createdAt: 'desc' },
    });
    const sides = new Set(verification?.assets.map((asset) => asset.side) || []);
    if (!verification || !sides.has('FRONT') || !sides.has('BACK') || [1, 2, 3].some((n) => !sides.has(`VEHICLE_${n}`))) {
        throw new AppError('Approve the pending RC submission only after its front, back, and three vehicle photos have been reviewed.', 409);
    }
    req.params.id = verification.id;
    return approveVerification(req, res);
};

// PUT /api/admin/vehicles/:id/reject
export const rejectVehicle = async (req, res) => {
    if (!isCanonicalUuid(req.params.id)) throw new AppError('Vehicle not found.', 404);
    const { reason } = req.body;
    const vehicle = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
    if (!vehicle) throw new AppError('Vehicle not found.', 404);
    assertRoadVehicle(vehicle);
    if (vehicle.isVerified) {
        const revokeReason = reason ? String(reason).slice(0, 300) : 'Verification revoked by an administrator.';
        await prisma.$transaction(async (tx) => {
            await lockVehicleVerification(tx, vehicle.id);
            await tx.vehicle.update({ where: { id: vehicle.id }, data: { isVerified: false } });
            await tx.rentalListing.updateMany({ where: { vehicleId: vehicle.id }, data: { isActive: false } });
            if (vehicle.licensePlate) {
                await tx.verification.updateMany({
                    where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate, status: 'VERIFIED' },
                    data: { status: 'REJECTED', verifiedAt: null, rejectionReason: revokeReason },
                });
            }
        });
        await notifyUser({
            userId: vehicle.ownerId,
            type: 'REQUEST_REJECTED',
            title: 'Vehicle verification revoked',
            body: `Verification for ${vehicle.make} ${vehicle.model} was revoked: ${revokeReason} Its listings were paused.`,
            data: { vehicleId: vehicle.id },
        });
        await logAdminAction(req, {
            action: 'VEHICLE_REVOKE', targetType: 'VEHICLE', targetId: vehicle.id,
            summary: `Revoked ${vehicle.make} ${vehicle.model} verification${reason ? `: ${String(reason).slice(0, 300)}` : ''}`,
        });
        return res.json({ success: true, message: 'Vehicle verification revoked and listings paused.' });
    }
    if (!vehicle.licensePlate) throw new AppError('This vehicle has no registration number to match an RC submission.', 409);
    const verification = await prisma.verification.findFirst({
        where: { userId: vehicle.ownerId, documentType: 'RC', documentNumber: vehicle.licensePlate, status: 'PENDING' },
        orderBy: { createdAt: 'desc' },
    });
    if (!verification) throw new AppError('Reject the matching pending RC submission from the document review queue.', 409);
    req.params.id = verification.id;
    return rejectVerification(req, res);
};
