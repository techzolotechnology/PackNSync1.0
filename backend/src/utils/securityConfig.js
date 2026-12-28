const MIN_SECRET_LENGTH = 32;

export function isAllowedOrigin(origin, allowedOrigins) {
    // The desktop app uses an opaque `file:` origin. Keep it usable, but never
    // allow that origin to send ambient cookies (see cors options in index.js).
    return !origin || origin === 'null' || allowedOrigins.includes(origin);
}

export const allowsCredentialedCors = (origin) => origin !== 'null';

export function getPublicApiOrigin({ apiPublicUrl, isProduction, protocol, host }) {
    const configured = String(apiPublicUrl || '').trim().replace(/\/$/, '');
    if (configured) return configured;
    if (isProduction) return 'https://api.pickandsync.com';
    return `${protocol}://${host}`.replace(/\/$/, '');
}

export function assertProductionSecrets(env = process.env) {
    if (env.NODE_ENV !== 'production') return;
    if (env.CASHFREE_MOCK === 'true') throw new Error('Payment simulation must be disabled in production.');
    if (env.ADMIN_MFA_REQUIRED === 'false') throw new Error('Admin MFA must be enabled in production.');
    if (env.DIGILOCKER_MOCK === 'true' || env.RC_OCR_AUTO_APPROVE === 'true') throw new Error('Simulated identity verification and automatic OCR approval must be disabled in production.');
    const access = env.JWT_SECRET || '';
    const refresh = env.JWT_REFRESH_SECRET || '';
    if (access.length < MIN_SECRET_LENGTH || refresh.length < MIN_SECRET_LENGTH) {
        throw new Error(`Production requires JWT_SECRET and JWT_REFRESH_SECRET to each contain at least ${MIN_SECRET_LENGTH} characters.`);
    }
    if (access === refresh) {
        throw new Error('Production JWT_SECRET and JWT_REFRESH_SECRET must be different values.');
    }
}
