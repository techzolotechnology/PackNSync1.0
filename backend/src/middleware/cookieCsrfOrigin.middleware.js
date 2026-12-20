const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Block simple cross-origin writes that rely on ambient browser auth cookies. */
export function cookieCsrfOrigin(allowedOrigins) {
    return (req, res, next) => {
        if (SAFE_METHODS.has(req.method) || req.headers.authorization?.startsWith('Bearer ')) return next();
        if (!req.cookies?.access_token && !req.cookies?.refresh_token) return next();

        const origin = req.get('Origin');
        if (!origin) return next(); // Native clients do not send browser Origin headers.
        if (origin === 'null' || !allowedOrigins.includes(origin)) {
            return res.status(403).json({ success: false, message: 'This request origin is not allowed.' });
        }
        next();
    };
}
