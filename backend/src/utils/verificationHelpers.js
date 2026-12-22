import { prisma } from './prisma.js';
import { AppError } from './AppError.js';

export const POLICY_VERSIONS = {
    KYC_DOCUMENTS: '2.0',
    RIDE_TERMS: '1.0',
    RENTAL_TERMS: '1.0',
    LISTING_TERMS: '1.0',
};

const REQUIRED_ACCOUNT_KYC = ['AADHAAR', 'PAN'];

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
    const accountDocumentsVerified = REQUIRED_ACCOUNT_KYC.every((type) => latestByType[type]?.status === 'VERIFIED');
    const isFullyVerified = accountDocumentsVerified;
    const isDriverVerified = latestByType.DL?.status === 'VERIFIED';
    const relevantDocuments = [...REQUIRED_ACCOUNT_KYC, 'DL', 'RC'];
    const hasPendingKyc = relevantDocuments.some((type) => ['PENDING', 'PROCESSING'].includes(latestByType[type]?.status));
    const hasMissingKyc = REQUIRED_ACCOUNT_KYC.some((type) => !latestByType[type]);
    const hasRejectedKyc = relevantDocuments.some((type) => latestByType[type]?.status === 'REJECTED');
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
        hasMissingDriverLicense: !isDriverVerified,
        hasRejectedKyc,
        policiesAccepted,
        policies,
    };
};

export const getUserVerificationState = async (userId) => {
    const [verifications, policies] = await Promise.all([
        prisma.verification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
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
    if (!state.isDriverVerified) {
        throw new AppError('Driving licence verification is required to book a self-drive vehicle.', 403);
    }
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
    if (!vehicle.isVerified) {
        throw new AppError(
            vehicle.rcUrl
                ? 'Vehicle RC is waiting for admin approval before you can list.'
                : 'Upload a clear RC photo for this vehicle before listing.',
            403,
        );
    }
};
