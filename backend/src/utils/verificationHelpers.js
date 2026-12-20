import { prisma } from './prisma.js';
import { AppError } from './AppError.js';

export const POLICY_VERSIONS = {
    RIDE_TERMS: '1.0',
    RENTAL_TERMS: '1.0',
    LISTING_TERMS: '1.0',
    VERIFICATION_DOCUMENT_REVIEW: '1.2',
};

export const REQUIRED_IDENTITY_DOCUMENTS = ['AADHAAR_FRONT', 'AADHAAR_BACK', 'PAN_FRONT', 'PAN_BACK'];
export const REQUIRED_DRIVER_DOCUMENTS = ['DL_FRONT', 'DL_BACK'];

export const latestVerificationsByType = (verifications = []) => {
    const latestByType = {};
    for (const record of verifications) {
        const existing = latestByType[record.documentType];
        if (!existing || record.createdAt > existing.createdAt) {
            latestByType[record.documentType] = record;
        }
    }
    return latestByType;
};

export const buildVerificationState = (verifications = [], policies = []) => {
    const latestByType = latestVerificationsByType(verifications);
    const isFullyVerified = REQUIRED_IDENTITY_DOCUMENTS.every((type) => latestByType[type]?.status === 'VERIFIED');
    const isDriverVerified = isFullyVerified && REQUIRED_DRIVER_DOCUMENTS.every((type) => latestByType[type]?.status === 'VERIFIED');
    const required = [...REQUIRED_IDENTITY_DOCUMENTS, ...REQUIRED_DRIVER_DOCUMENTS];
    const hasPendingKyc = required.some((type) => latestByType[type]?.status === 'PENDING');
    const hasMissingKyc = REQUIRED_IDENTITY_DOCUMENTS.some((type) => !latestByType[type] || latestByType[type].status === 'WITHDRAWN');
    const hasRejectedKyc = required.some((type) => ['REJECTED', 'EXPIRED'].includes(latestByType[type]?.status));
    const policiesAccepted = {};
    for (const policy of policies) {
        policiesAccepted[policy.policyType] = policy;
    }

    return {
        verifications: Object.values(latestByType),
        latestByType,
        isFullyVerified,
        isDriverVerified,
        hasPendingKyc,
        hasMissingKyc,
        hasRejectedKyc,
        policiesAccepted,
        policies,
    };
};

export const getUserVerificationState = async (userId) => {
    const [verifications, policies] = await Promise.all([
        prisma.verification.findMany({
            where: { userId }, orderBy: { createdAt: 'desc' },
            select: { id: true, documentType: true, documentNumber: true, status: true, rejectionReason: true, verifiedAt: true, createdAt: true },
        }),
        prisma.policyAcceptance.findMany({ where: { userId }, orderBy: { acceptedAt: 'desc' } }),
    ]);
    return buildVerificationState(verifications, policies);
};

export const hasAcceptedPolicy = (policies, policyType) => {
    const version = POLICY_VERSIONS[policyType];
    return policies.some((p) => p.policyType === policyType && p.policyVersion === version);
};

export const assertFullyVerified = async (userId) => {
    const state = await getUserVerificationState(userId);
    if (!state.isFullyVerified) {
        throw new AppError('Identity verification required. Complete KYC at /verify.', 403);
    }
    return state;
};

export const assertDriverVerified = async (userId) => {
    const state = await getUserVerificationState(userId);
    if (!state.isDriverVerified) throw new AppError('Verified Aadhaar, PAN, and both sides of your driving licence are required to rent or drive.', 403);
    return state;
};

export const assertPolicyAccepted = async (userId, policyType) => {
    const version = POLICY_VERSIONS[policyType];
    if (!version) throw new AppError('Unknown policy type.', 400);

    const existing = await prisma.policyAcceptance.findFirst({
        where: { userId, policyType, policyVersion: version },
    });
    if (!existing) {
        throw new AppError(`You must accept ${policyType.replace('_', ' ').toLowerCase()} before continuing.`, 403);
    }
    return existing;
};

export const assertVehicleVerified = async (vehicle) => {
    if (!Array.isArray(vehicle.images) || vehicle.images.length < 3) {
        throw new AppError('Add at least three clear vehicle photos before creating a rental listing.', 403);
    }
    if (!vehicle.isVerified) {
        throw new AppError(
            vehicle.rcUrl
                ? 'Vehicle RC is waiting for admin approval before you can list.'
                : 'Upload a clear RC photo for this vehicle before listing.',
            403,
        );
    }
};
