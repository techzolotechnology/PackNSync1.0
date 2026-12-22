import 'express-async-errors';
import express from 'express';
import http from 'http';
import { tripPollRouter, remindPolls } from './routes/tripPoll.routes.js';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { cookieCsrfOrigin } from './middleware/cookieCsrfOrigin.middleware.js';
import { rateLimit } from 'express-rate-limit';
import { Server } from 'socket.io';
import dotenv from 'dotenv';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

import { authRouter } from './routes/auth.routes.js';
import { userRouter } from './routes/user.routes.js';
import { tripRouter } from './routes/trip.routes.js';
import { itineraryRouter } from './routes/itinerary.routes.js';
import { expenseRouter } from './routes/expense.routes.js';
import { notificationRouter } from './routes/notification.routes.js';
import { paymentRouter } from './routes/payment.routes.js';
import { adminRouter } from './routes/admin.routes.js';
import { vehicleRouter } from './routes/vehicle.routes.js';
import { rentalRouter } from './routes/rental.routes.js';
import { rideRouter } from './routes/ride.routes.js';
import { verificationRouter } from './routes/verification.routes.js';
import { exploreRouter } from './routes/explore.routes.js';
import { walletRouter } from './routes/wallet.routes.js';
import { shareRouter } from './routes/share.routes.js';
import { reportRouter } from './routes/report.routes.js';
import { offerRouter } from './routes/offer.routes.js';
import { aviationRouter } from './routes/aviation.routes.js';
import { pricingRouter } from './routes/pricing.routes.js';
import { premiumSubscriptionRouter } from './routes/premiumSubscription.routes.js';
import { savedPlaceRouter } from './routes/savedPlace.routes.js';
import { waitlistRouter } from './routes/waitlist.routes.js';
import { websiteGrowthRouter } from './routes/websiteGrowth.routes.js';
import { blogRouter } from './routes/blog.routes.js';
import { prisma } from './utils/prisma.js';
import { healthRouter } from './routes/health.routes.js';
import { prepareWebsiteGrowth } from './utils/prepareWebsiteGrowth.js';
import { prepareExploreAiChat } from './utils/prepareExploreAiChat.js';
import { prepareTravelBlog } from './utils/prepareTravelBlog.js';
import { prepareOfferClaims } from './utils/prepareOfferClaims.js';
import { reconcileHostRefreshMigration } from './utils/reconcileHostRefreshMigration.js';
import { releaseDueEarnings } from './utils/hostEarnings.js';
import { expireDuePromoGrants, remindExpiringPromoGrants } from './utils/promoGrants.js';
import { expirePendingVerificationDocuments } from './utils/verificationRetention.js';
import { reconcileStuckTopups } from './controllers/wallet.controller.js';
import { remindPremiumSubscriptions } from './utils/premiumSubscriptions.js';
import { reconcileReferralRewards } from './utils/referrals.js';
import { errorHandler } from './middleware/error.middleware.js';
import { notFound } from './middleware/notFound.middleware.js';
import { registerSocketHandlers } from './socket/index.js';
import { describeEmailConfig } from './utils/mailer.js';
import { allowsCredentialedCors, assertProductionSecrets, getPublicApiOrigin, isAllowedOrigin } from './utils/securityConfig.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.set('trust proxy', 1);
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 3001;
const HOST = process.env.API_HOST || '0.0.0.0';
let hostSessionMigration = process.env.NODE_ENV === 'production' ? 'checking' : undefined;
let hostSessionMigrationError;

const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:8080',
  'http://127.0.0.1:8080',
  'http://localhost:19006',
  'http://127.0.0.1:19006',
  'https://techzolotechnology.github.io',
  'https://pickandsync.com',
  'https://www.pickandsync.com',
];

function parseOrigins(...values) {
  return values
    .flatMap((value) => String(value || '').split(','))
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

// Merge env + production site origins so custom-domain logins never get CORS-blocked
// when Render FRONTEND_URL still points at an old github.io URL.
const allowedOrigins = [...new Set([
  ...DEFAULT_ORIGINS,
  ...parseOrigins(process.env.FRONTEND_URLS, process.env.FRONTEND_URL),
])];

function allowClientOrigin(origin, callback) {
  if (isAllowedOrigin(origin, allowedOrigins)) {
    return callback(null, true);
  }
  console.warn(`[CORS] blocked origin: ${origin}`);
  // Do not throw: browsers otherwise report only a generic CORS failure.
  return callback(null, false);
}

const corsOptions = (req, callback) => {
  const origin = req.get('Origin');
  if (!isAllowedOrigin(origin, allowedOrigins)) {
    console.warn(`[CORS] blocked origin: ${origin}`);
    callback(null, { origin: false });
    return;
  }
  callback(null, {
    origin: origin || true,
    credentials: allowsCredentialedCors(origin),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    optionsSuccessStatus: 204,
  });
};

// Socket.IO
const io = new Server(httpServer, {
  cors: {
    origin: allowClientOrigin,
    methods: ['GET', 'POST'],
    credentials: false,
  },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    callback(null, isAllowedOrigin(origin, allowedOrigins));
  },
});

// Attach io to app for use in routes
app.set('io', io);
registerSocketHandlers(io);

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      fontSrc: ["'self'", 'data:'],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'"],
    },
  },
}));
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use('/api/website-growth', websiteGrowthRouter);

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);
app.use(cookieParser());
app.use('/api', cookieCsrfOrigin(allowedOrigins));
app.use('/api/blog', blogRouter);

// Body parsing
// Stripe signs the exact raw bytes, so its webhook must skip JSON parsing.
app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
app.use('/api/premium-subscriptions/webhook/cashfree', express.raw({ type: 'application/json' }));
app.use('/api/wallet/webhook/cashfree', express.raw({ type: 'application/json' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// RC documents are identity documents: never serve them publicly.
// Admins fetch them through GET /api/admin/rc-files/:filename.
app.use('/uploads/rc', (_req, res) => res.status(404).end());
app.use('/uploads/verification', (_req, res) => res.status(404).end());
// Report evidence is private too (GET /api/reports/evidence/:file).
app.use('/uploads/reports', (_req, res) => res.status(404).end());
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Logging
if (process.env.NODE_ENV !== 'test') {
  app.use(morgan('dev'));
}

// Health check
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
  });
});
app.use('/health', healthRouter);

app.get('/api/config', (req, res) => {
  const publicOrigin = getPublicApiOrigin({
    apiPublicUrl: process.env.API_PUBLIC_URL,
    isProduction: process.env.NODE_ENV === 'production',
    protocol: req.protocol,
    host: req.get('host'),
  });
  res.json({
    success: true,
    apiBaseUrl: `${publicOrigin}/api`,
    socketUrl: publicOrigin,
    clients: ['web', 'desktop', 'android', 'ios', 'expo-web'],
  });
});

// Root route
app.get('/', (_req, res) => {
  res.json({
    message: 'Welcome to PickAndSync API',
    status: 'running',
    docs: '/api-docs', // placeholder if there are docs
    version: '1.0.0'
  });
});

// API routes
app.use('/api/auth', authRouter);
app.use('/api/users', userRouter);
app.use('/api/trips/polls', tripPollRouter);
app.use('/api/trips', tripRouter);
app.use('/api/trips', itineraryRouter);
app.use('/api/trips', expenseRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/admin', adminRouter);
app.use('/api/vehicles', vehicleRouter);
app.use('/api/rentals', rentalRouter);
app.use('/api/rides', rideRouter);
app.use('/api/verifications', verificationRouter);
app.use('/api/explore', exploreRouter);
app.use('/api/wallet', walletRouter);
app.use('/api/reports', reportRouter);
app.use('/api/offers', offerRouter);
app.use('/api/aviation', aviationRouter);
app.use('/api/pricing', pricingRouter);
app.use('/api/premium-subscriptions', premiumSubscriptionRouter);
app.use('/api/saved-places', savedPlaceRouter);
app.use('/api/waitlist', waitlistRouter);

// Link-preview pages for shared trips (Open Graph for WhatsApp etc.)
app.use('/share', shareRouter);

// Error handling
app.use(notFound);
app.use(errorHandler);

/**
 * Background sweeps (every 15 min): pay out host earnings whose hold period
 * has passed, expire promo credit past its date (and remind people first),
 * settle pending top-ups and repair missed referral credits. All are idempotent, so running them on
 * several instances at once is safe.
 */
const SWEEP_MS = 15 * 60 * 1000;
async function runSweeps() {
    remindPolls().catch(() => console.warn('[poll] Reminder sweep failed'));
    try {
        const earnings = await releaseDueEarnings();
        if (earnings.released) console.log(`[sweep] released ${earnings.released} host earning(s)`);
    } catch (err) {
        console.error('[sweep] earnings failed:', err.message || err);
    }
    try {
        const expired = await expireDuePromoGrants();
        if (expired.usersExpired) console.log('[sweep] promo credit expired', expired);
        const reminders = await remindExpiringPromoGrants();
        if (reminders.reminded) console.log('[sweep] promo expiry reminders', reminders);
    } catch (err) {
        console.error('[sweep] promo credit failed:', err.message || err);
    }
    try {
        const topups = await reconcileStuckTopups();
        if (topups.checked) console.log('[sweep] top-ups', topups);
    } catch (err) {
        console.error('[sweep] top-ups failed:', err.message || err);
    }
    try {
        const credited = await reconcileReferralRewards();
        if (credited) console.log(`[sweep] issued ${credited} missed referral credit(s)`);
    } catch (err) {
        console.error('[sweep] referral rewards failed:', err?.code || err?.name);
    }
    try {
        const premium = await remindPremiumSubscriptions();
        if (premium.reminded) console.log('[sweep] premium reminders', premium);
    } catch (err) {
        console.error('[sweep] premium reminders failed:', err.message || err);
    }
    try {
        const verification = await expirePendingVerificationDocuments();
        if (verification.markedExpired || verification.deleted || verification.pendingDeletion) console.log('[sweep] verification documents', verification);
    } catch (err) {
        console.error('[sweep] verification document retention failed:', err.message || err);
    }
}
if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_SWEEPS !== 'true') {
    setTimeout(runSweeps, 60 * 1000).unref();
    setInterval(runSweeps, SWEEP_MS).unref();
}

if (process.env.NODE_ENV === 'production') {
  assertProductionSecrets();
  // Render starts Node directly. Finish the offer migration before serving requests.
  await prepareOfferClaims(prisma);
  reconcileHostRefreshMigration({ liveClient: prisma, databaseUrl: process.env.DATABASE_URL })
    .then(() => { hostSessionMigration = 'clear'; })
    .catch((error) => {
      hostSessionMigration = 'error';
      const safeCode = String(error.meta?.code || error.stderr?.match(/\bP\d{4}\b/)?.[0] || error.code || '');
      hostSessionMigrationError = /^(?:P\d{4}|[0-9A-Z]{5})$/.test(safeCode) ? safeCode : 'migration_error';
      console.error('[migrate] Host refresh recovery failed:', hostSessionMigrationError);
    });
  prepareExploreAiChat(prisma).catch((error) => {
    console.error('[Explore AI] Could not prepare chat storage:', error.code || error.name);
  });
  prepareTravelBlog(prisma).catch((error) => {
    console.error('[migrate] Could not prepare the travel blog:', error.code || error.name);
  });
  prepareWebsiteGrowth(prisma).catch((error) => {
    console.error('[website growth] Could not prepare storage:', error.code || error.name);
  });
}

httpServer.listen(PORT, HOST, () => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .find((net) => net?.family === 'IPv4' && !net.internal)?.address;
  console.log(`🚀 PickAndSync API running on http://localhost:${PORT}`);
  if (lan && (HOST === '0.0.0.0' || HOST === '::')) console.log(`📱 Android/other devices: http://${lan}:${PORT}/api`);
  const email = describeEmailConfig();
  console.log(`[mail] provider=${email.provider} region=${email.region} zeptomailApi=${email.zeptoMailApi} smtp=${email.smtp}`);
});

export { app, io };
