import { AppError } from '../utils/AppError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export function createCookieWriteProtection(allowedOrigins, { production = false } = {}) {
    const trusted = new Set(allowedOrigins.filter(origin => {
        if (!origin || origin === 'null') return false;
        try { return !production || new URL(origin).protocol === 'https:'; } catch { return false; }
    }));
    return (req, _res, next) => {
        if (SAFE_METHODS.has(req.method)) return next();
        const refreshWithCookie = /^\/api\/auth\/refresh\/?$/i.test(req.path) && Boolean(req.cookies?.refresh_token);
        const hasAuthCookie = Boolean(req.cookies?.access_token || req.cookies?.refresh_token);
        const hasExplicitBearer = /^Bearer \S+$/.test(req.get('Authorization') || '');
        if (!refreshWithCookie && (!hasAuthCookie || hasExplicitBearer)) return next();
        let origin = req.get('Origin');
        if (!origin) {
            try { origin = new URL(req.get('Referer')).origin; } catch { /* Missing origin is not trusted. */ }
        }
        if (!trusted.has(origin)) return next(new AppError('Untrusted origin for a cookie-authenticated request.', 403, 'CSRF_ORIGIN'));
        next();
    };
}
