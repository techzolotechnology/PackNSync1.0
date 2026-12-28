import { AppError } from '../utils/AppError.js';

export const adminMfaRequired = () => process.env.NODE_ENV === 'production' || process.env.ADMIN_MFA_REQUIRED !== 'false';

/** How long a passed 2FA check lasts before the admin must enter a new code. */
export const adminMfaSessionMs = () => {
    const hours = Number(process.env.ADMIN_MFA_SESSION_HOURS || 12);
    return (Number.isFinite(hours) && hours > 0 ? hours : 12) * 3600 * 1000;
};

export const hasVerifiedAdminMfa = (user, auth, now = Date.now()) => {
    if (user?.role !== 'ADMIN') return false;
    if (!adminMfaRequired()) return true;
    const mfaAt = Number(auth?.mfaAt);
    const age = now - mfaAt;
    return Boolean(user.totpEnabled && Number.isFinite(mfaAt) && mfaAt > 0 && age >= 0 && age <= adminMfaSessionMs());
};

/**
 * Admin routes need a token that passed two-factor recently. Admins without
 * an authenticator get MFA_SETUP_REQUIRED and must enroll first.
 */
export const requireAdminMfa = (req, _res, next) => {
    if (!adminMfaRequired()) return next();
    if (!req.user?.totpEnabled) {
        return next(new AppError('Set up Google Authenticator to use the admin panel.', 403, 'MFA_SETUP_REQUIRED'));
    }
    if (!hasVerifiedAdminMfa(req.user, req.auth)) {
        return next(new AppError('Enter your authenticator code to continue.', 403, 'MFA_REQUIRED'));
    }
    next();
};

/** Enforce recent MFA only when these shared routes are used by an admin. */
export const requireAdminMfaForAdmin = (req, res, next) => {
    if (req.user?.role !== 'ADMIN') return next();
    return requireAdminMfa(req, res, next);
};
