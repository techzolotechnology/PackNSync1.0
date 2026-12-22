import rateLimit from 'express-rate-limit';

const limitMessage = (message) => ({ success: false, message });

/** OTP request/verify: tight per-IP cap on top of the per-account attempt limit. */
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: limitMessage('Too many sign-in attempts. Please try again in a few minutes.'),
});

/**
 * Endpoints that call paid third-party APIs (OpenAI, Google Places).
 * Keyed by user when signed in, otherwise by IP.
 */
export const paidApiLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user?.id ? `user:${req.user.id}` : `ip:${req.ip}`),
    message: limitMessage('Explore limit reached. Please try again later.'),
});

/** Screenshot OCR is CPU intensive; keep imports to a small per-account budget. */
export const tripMediaImportLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 8,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => (req.user?.id ? `trip-media:${req.user.id}` : `ip:${req.ip}`),
    message: limitMessage('You have reached the hourly travel-inspiration import limit. Try again later.'),
});

/** Keep repeated private-document uploads bounded per signed-in account. */
export const verificationUploadLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 12,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `verification:${req.user.id}`,
    message: limitMessage('Too many verification uploads. Please try again later.'),
});

/** Guest planner previews are kept tighter because generation may call paid providers. */
export const guestPlannerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => Boolean(req.user),
    message: limitMessage('Guest itinerary preview limit reached. Sign in to continue planning.'),
});
