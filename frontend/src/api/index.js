import axios from 'axios';

import { API_BASE_URL } from '../config/backend.js';
import { withNetworkRetry } from '../utils/apiResilience.js';

const api = axios.create({
    baseURL: API_BASE_URL,
    withCredentials: true,
    headers: { 'Content-Type': 'application/json' },
    // OTP + Render cold start can exceed 20s; still fail eventually
    timeout: 45000,
});

// Refresh credentials are kept in the API's HttpOnly cookie, never browser storage.
// Clear the legacy localStorage copy left by older releases.
try { localStorage.removeItem('refresh_token'); } catch { /* storage can be unavailable in privacy-restricted contexts */ }

// Auth generations make late responses from old sessions unusable.
let authGeneration = 0;
let refreshTask = null;
const authChanged = () => Object.assign(new Error('Your session changed. Please sign in again.'), { code: 'SESSION_CHANGED' });
export function resetAuthSessionGeneration() {
    authGeneration += 1;
    refreshTask = null;
    return authGeneration;
}
export const getAuthSessionGeneration = () => authGeneration;

// Request interceptor: attach access token; let the browser set multipart boundaries
api.interceptors.request.use((config) => {
    if (config._authGeneration !== undefined && config._authGeneration !== authGeneration) throw authChanged();
    config._authGeneration = authGeneration;
    const token = localStorage.getItem('access_token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    // Default Content-Type: application/json breaks FormData (multer never sees the file).
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
        if (config.headers && typeof config.headers.delete === 'function') {
            config.headers.delete('Content-Type');
        } else if (config.headers) {
            delete config.headers['Content-Type'];
            delete config.headers['content-type'];
        }
    }
    return config;
});

// Response interceptor: use one refresh per auth generation.
function renewAccessToken(generation) {
    if (refreshTask) return refreshTask;
    const task = (async () => {
        try {
            const res = await api.post('/auth/refresh', {});
            if (generation !== authGeneration) throw authChanged();
            const accessToken = res.data?.accessToken;
            if (!accessToken) throw new Error('No access token returned.');
            localStorage.setItem('access_token', accessToken);
            return accessToken;
        } catch (error) {
            // Do not clear a new login or discard a session because of temporary network failure.
            if (generation === authGeneration && [401,403].includes(error.response?.status)) {
                resetAuthSessionGeneration();
                localStorage.removeItem('access_token');
                try { localStorage.removeItem('auth-storage'); } catch { /* ignore */ }
                if (typeof window !== 'undefined' && !window.location.search.includes('auth=login')) {
                    const next = encodeURIComponent(`${window.location.pathname}${window.location.search}${window.location.hash}`);
                    window.location.href = `/?auth=login&next=${next}`;
                }
            }
            throw error;
        }
    })();
    refreshTask = task;
    void task.finally(() => { if (refreshTask === task) refreshTask = null; }).catch(() => {});
    return task;
}

api.interceptors.response.use(
    (response) => {
        if (response.config?._authGeneration !== undefined && response.config._authGeneration !== authGeneration) throw authChanged();
        return response;
    },
    async (error) => {
        const originalRequest = error.config;
        if (!originalRequest) throw error;
        const generation = originalRequest._authGeneration;
        if (generation !== authGeneration) throw authChanged();
        const mfaCode = error.response?.status === 403 ? error.response?.data?.code : null;
        if ((mfaCode === 'MFA_REQUIRED' || mfaCode === 'MFA_SETUP_REQUIRED') && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pns:admin-mfa', { detail: mfaCode }));
        }
        const url = originalRequest.url || '';
        const isAuthPublic = ['/auth/refresh','/auth/request-otp','/auth/verify-otp','/auth/logout'].some(path=>url.includes(path));
        if (error.response?.status === 401 && !originalRequest._retry && !isAuthPublic) {
            originalRequest._retry = true;
            // If another request just refreshed, use its token instead of rotating again.
            const currentToken = localStorage.getItem('access_token');
            const sentToken = originalRequest.headers?.Authorization;
            const accessToken = currentToken && sentToken !== `Bearer ${currentToken}`
                ? currentToken : await renewAccessToken(generation);
            if (generation !== authGeneration) throw authChanged();
            originalRequest.headers.Authorization = `Bearer ${accessToken}`;
            return api(originalRequest);
        }
        throw error;
    }
);

export default api;

// ── Helper functions ──────────────────────────────────────────────

export const authApi = {
    // Auto-retry only on network blips (ERR_NETWORK_CHANGED), not on 4xx/5xx
    requestOtp: (data) => withNetworkRetry(
        () => api.post('/auth/request-otp', data, { timeout: 45000 }),
        { retries: 2, delayMs: 1000 },
    ),
    verifyOtp: (data) => withNetworkRetry(
        () => api.post('/auth/verify-otp', data, { timeout: 45000 }),
        { retries: 1, delayMs: 800 },
    ),
    logout: () => api.post('/auth/logout'),
    refresh: () => api.post('/auth/refresh'),
    me: () => api.get('/auth/me'),
};

export const tripsApi = {
    getAll: (params) => api.get('/trips', { params }),
    getMine: (params) => api.get('/trips/mine', { params }),
    getCoverSuggestions: (q) => api.get('/trips/cover-suggestions', { params: { q } }),
    getById: (id, params) => api.get(`/trips/${id}`, { params }),
    getCarSuggestions: (id, params) => api.get(`/trips/${id}/car-suggestions`, { params }),
    create: (data) => api.post('/trips', data),
    update: (id, data) => api.put(`/trips/${id}`, data),
    delete: (id) => api.delete(`/trips/${id}`),
    join: (id, data = {}) => api.post(`/trips/${id}/join`, data),
    createInvite: (id, data = {}) => api.post(`/trips/${id}/invite`, data),
    leave: (id) => api.post(`/trips/${id}/leave`),
    updateMember: (tripId, userId, data) => api.put(`/trips/${tripId}/members/${userId}`, data),
    createAnnouncement: (id, data) => api.post(`/trips/${id}/announcements`, data),
    deleteAnnouncement: (tripId, announcementId) => api.delete(`/trips/${tripId}/announcements/${announcementId}`),
    getMessages: (id, params) => api.get(`/trips/${id}/messages`, { params }),
    getChatUnread: () => api.get('/trips/chat-unread'),
    markChatRead: (id) => api.post(`/trips/${id}/messages/read`),
    getBudgetReadiness: (id) => api.get(`/trips/${id}/budget-readiness`),
    saveBudgetReadiness: (id, budgetCeiling) => api.put(`/trips/${id}/budget-readiness`, { budgetCeiling }),
};

export const itineraryApi = {
    getAll: (tripId) => api.get(`/trips/${tripId}/itinerary`),
    create: (tripId, data) => api.post(`/trips/${tripId}/itinerary`, data),
    update: (tripId, itemId, data) => api.put(`/trips/${tripId}/itinerary/${itemId}`, data),
    delete: (tripId, itemId) => api.delete(`/trips/${tripId}/itinerary/${itemId}`),
};

export const tripPlaceBoardApi = {
    list: (tripId) => api.get(`/trips/${tripId}/place-ideas`),
    create: (tripId, data) => api.post(`/trips/${tripId}/place-ideas`, data),
    remove: (tripId, ideaId) => api.delete(`/trips/${tripId}/place-ideas/${ideaId}`),
    vote: (tripId, ideaId, vote) => api.put(`/trips/${tripId}/place-ideas/${ideaId}/vote`, { vote }),
    comment: (tripId, ideaId, body) => api.post(`/trips/${tripId}/place-ideas/${ideaId}/comments`, { body }),
    listImports: (tripId) => api.get(`/trips/${tripId}/saved-media`),
    importMedia: (tripId, formData) => api.post(`/trips/${tripId}/saved-media/import`, formData),
};

export const expensesApi = {
    getAll: (tripId) => api.get(`/trips/${tripId}/expenses`),
    create: (tripId, data) => api.post(`/trips/${tripId}/expenses`, data),
    delete: (tripId, expenseId) => api.delete(`/trips/${tripId}/expenses/${expenseId}`),
    getBalances: (tripId) => api.get(`/trips/${tripId}/expenses/balances`),
    getLedger: (tripId) => api.get(`/trips/${tripId}/expenses/ledger`),
    saveUpiId: (tripId, upiId) => api.put(`/trips/${tripId}/expenses/upi`, { upiId }),
    startSettlement: (tripId, recipientId, amount) => api.post(`/trips/${tripId}/expenses/settlements`, { recipientId, amount }),
    updateSettlement: (tripId, id, action, reference) =>
        api.patch(`/trips/${tripId}/expenses/settlements/${id}`, { action, reference }),
};

export const usersApi = {
    getById: (id) => api.get(`/users/${id}`),
    getReferral: () => api.get('/users/me/referral'),
    update: (id, data) => api.put(`/users/${id}`, data),
    delete: (id) => api.delete(`/users/${id}`),
    getTrips: (id) => api.get(`/users/${id}/trips`),
    uploadAvatar: (file) => {
        const form = new FormData();
        form.append('image', file);
        return api.post('/users/avatar', form, { timeout: 90000 });
    },
};

export const notificationsApi = {
    getAll: () => api.get('/notifications'),
    markRead: (id) => api.put(`/notifications/${id}/read`),
    markAllRead: () => api.put('/notifications/read-all'),
};

export const ridesApi = {
    getProviders: () => api.get('/rides/providers'),
    getUberSetup: () => api.get('/rides/uber/setup'),
    compare: (params) => api.get('/rides/compare', { params }),
    getLinkedAccounts: () => api.get('/rides/linked-accounts'),
    linkAccount: (data) => api.post('/rides/link-account', data),
    sendOTP: (data) => api.post('/rides/auth/otp/send', data),
    verifyOTP: (data) => api.post('/rides/auth/otp/verify', data),
    book: (data) => api.post('/rides/book', data),
    getMyRides: () => api.get('/rides/my'),
};

export const rentalsApi = {
    getListings: (params) => api.get('/rentals/listings', { params }),
    getSuggestions: (params) => api.get('/rentals/suggestions', { params }),
    getById: (id) => api.get(`/rentals/listings/${id}`),
    createListing: (data) => api.post('/rentals/listings', data),
    book: (data) => api.post('/rentals/bookings', data),
    getMyBookings: () => api.get('/rentals/bookings/my'),
    getHostBookings: () => api.get('/rentals/bookings/host'),
    getMyEarnings: () => api.get('/rentals/earnings/my'),
    cancelBooking: (id) => api.patch(`/rentals/bookings/${id}/cancel`),
    respondToBooking: (id, status) => api.patch(`/rentals/bookings/${id}/respond`, { status }),
    payBooking: (id, data = { method: 'wallet' }) => api.post(`/rentals/bookings/${id}/pay`, data),
    // Price to pay now, after any offer discount
    quoteBooking: (id) => api.get(`/rentals/bookings/${id}/quote`),
    reviewDriver: (id, data) => api.post(`/rentals/bookings/${id}/driver-review`, data),
    getDriverReviews: (userId) => api.get(`/rentals/drivers/${userId}/reviews`),
    getInspection: (bookingId) => api.get(`/rentals/bookings/${bookingId}/inspection`),
    checkinInspection: (bookingId, data) => api.post(`/rentals/bookings/${bookingId}/inspection/checkin`, data),
    checkoutInspection: (bookingId, data) => api.post(`/rentals/bookings/${bookingId}/inspection/checkout`, data),
    fileClaim: (bookingId, data = {}) => api.post(`/rentals/bookings/${bookingId}/claim`, data),
};


export const walletApi = {
    get: () => api.get('/wallet'),
    transactions: (params) => api.get('/wallet/transactions', { params }),
    topup: (amount) => api.post('/wallet/topup', { amount }),
    verifyTopup: (orderId) => api.post('/wallet/topup/verify', { orderId }),
    withdraw: (data) => api.post('/wallet/withdraw', data),
};

export const vehiclesApi = {
    create: (data) => api.post('/vehicles', data),
    getMine: () => api.get('/vehicles/my'),
    getById: (id) => api.get(`/vehicles/${id}`),
    update: (id, data) => api.put(`/vehicles/${id}`, data),
    delete: (id) => api.delete(`/vehicles/${id}`),
    uploadImage: (file) => {
        const form = new FormData();
        form.append('image', file);
        return api.post('/vehicles/upload-image', form, { timeout: 90000 });
    },
};

export const exploreApi = {
    getExamples: () => api.get('/explore/examples'),
    getStatus: () => api.get('/explore/status'),
    getPlannerMeta: () => api.get('/explore/planner/meta'),
    search: (query, limit = 5, { lat, lng } = {}) =>
        api.post('/explore/search', { query, limit, lat, lng }),
    chat: (message, { sessionId, lat, lng, limit = 5 } = {}) =>
        api.post('/explore/chat', { message, sessionId, lat, lng, limit }),
    clearChat: (sessionId) => api.post('/explore/chat/clear', { sessionId }),
    getCurrentChat: () => api.get('/explore/chat/current'),
    startChat: (contact) => api.post('/explore/chat/start', contact),
    draftTrip: (data) => api.post('/explore/chat/trip-draft', data),
    listPlans: () => api.get('/explore/plans'),
    // Itinerary generation chains an LLM call with geocoding lookups
    generatePlan: (data) => api.post('/explore/plans/generate', data, { timeout: 120000 }),
    savePlanPreview: (data) => api.post('/explore/plans/save-preview', data),
    getPlan: (id) => api.get(`/explore/plans/${id}`),
    updatePlan: (id, data) => api.put(`/explore/plans/${id}`, data),
    regeneratePlan: (id, data) => api.post(`/explore/plans/${id}/regenerate`, data, { timeout: 120000 }),
    savePlan: (id) => api.post(`/explore/plans/${id}/save`),
    deletePlan: (id) => api.delete(`/explore/plans/${id}`),
    updatePlanStop: (planId, stopId, data) => api.patch(`/explore/plans/${planId}/stops/${stopId}`, data),
    deletePlanStop: (planId, stopId) => api.delete(`/explore/plans/${planId}/stops/${stopId}`),
};

export const savedPlacesApi = {
    list: () => api.get('/saved-places'),
    save: (place) => api.post('/saved-places', place),
    remove: (id) => api.delete(`/saved-places/${id}`),
};

export const waitlistApi = {
    join: (data) => api.post('/waitlist', data),
};

export const verificationsApi = {
    getStatus: () => api.get('/verifications/status'),
    getPolicyStatus: () => api.get('/verifications/policies/status'),
    submit: (documentType, file, emergencyToken) => {
        const form = new FormData();
        form.append('documentType', documentType);
        form.append('emergencyToken', emergencyToken);
        form.append('document', file);
        return api.post('/verifications/submit', form, { timeout: 45000 });
    },
    connectDigiLocker: () => api.post('/verifications/digilocker/connect'),
    syncCashfreeDigiLockerStatus: (verificationId) => api.post('/verifications/cashfree/digilocker/status', { verificationId }),
    verifyDrivingLicenseWithCashfree: (licenseNumber, dateOfBirth) => api.post('/verifications/cashfree/driving-license', { licenseNumber, dateOfBirth }),
    submitRc: (licensePlate) => api.post('/verifications/digilocker/rc', { licensePlate }),
    uploadRcOcr: (licensePlate, file) => {
        const form = new FormData();
        form.append('licensePlate', licensePlate);
        form.append('rcImage', file);
        return api.post('/verifications/rc/upload', form, { timeout: 120000 });
    },
    acceptPolicy: (policyType) => api.post('/verifications/policies/accept', { policyType }),
};

export const adminApi = {
    getWaitlist: (page = 1) => api.get('/admin/waitlist', { params: { page } }),
    getAiChats: (filters) => api.post('/admin/ai-chats/search', filters),
    getAiChat: (id) => api.get(`/admin/ai-chats/${id}`),
    getStats: () => api.get('/admin/stats'),
    updatePremiumBannerPrice: (price) => api.put('/admin/pricing/premium-banner', { price }),
    getUsers: (params) => api.get('/admin/users', { params }),
    updateUserRole: (id, role) => api.put(`/admin/users/${id}/role`, { role }),
    banUser: (id, isBanned, banReason) => api.put(`/admin/users/${id}/ban`, { isBanned, banReason }),
    deleteUser: (id) => api.delete(`/admin/users/${id}`),
    getTrips: (params) => api.get('/admin/trips', { params }),
    getHosts: () => api.get('/admin/hosts'),
    updateTrip: (id, data) => api.patch(`/admin/trips/${id}`, data),
    updateTripMember: (tripId, userId, status) => api.put(`/admin/trips/${tripId}/members/${userId}`, { status }),
    deleteTrip: (id) => api.delete(`/admin/trips/${id}`),
    getVerifications: (params) => api.get('/admin/verifications', { params }),
    approveVerification: (id) => api.put(`/admin/verifications/${id}/approve`),
    rejectVerification: (id, reason) => api.put(`/admin/verifications/${id}/reject`, { reason }),
    getVehicles: () => api.get('/admin/vehicles'),
    verifyVehicle: (id) => api.put(`/admin/vehicles/${id}/verify`),
    rejectVehicle: (id, reason) => api.put(`/admin/vehicles/${id}/reject`, { reason }),
    getRentalListings: () => api.get('/admin/rentals/listings'),
    setListingActive: (id, isActive) => api.patch(`/admin/rentals/listings/${id}`, { isActive }),
    getRentalBookings: (params) => api.get('/admin/rentals/bookings', { params }),
    updateBookingStatus: (id, status) => api.patch(`/admin/rentals/bookings/${id}`, { status }),
    getPayments: (params) => api.get('/admin/payments', { params }),
    refundPayment: (id) => api.post(`/admin/payments/${id}/refund`),
    getOverview: () => api.get('/admin/overview'),
    getWebsiteGrowth: () => api.get('/admin/website-growth'),
    getGrowthPipeline: () => api.get('/admin/growth-pipeline'),
    getNewYearSignupPromo: () => api.get('/admin/signup-promo/new-year-2027'),
    controlNewYearSignupPromo: (payload) => api.post('/admin/signup-promo/new-year-2027/control', payload),
    changeGrowthPipeline: (payload) => api.post('/admin/growth-pipeline/change', payload),
    getUserDetail: (id) => api.get(`/admin/users/${id}/detail`),
    grantPromo: (id, amount, reason, expiresAt) => api.post(`/admin/users/${id}/promo`, { amount, reason, expiresAt }),
    getWithdrawals: (status = 'PENDING') => api.get('/admin/wallet/withdrawals', { params: { status } }),
    completeWithdrawal: (id, reference) => api.post(`/admin/wallet/withdrawals/${id}/complete`, { reference }),
    rejectWithdrawal: (id, reason) => api.post(`/admin/wallet/withdrawals/${id}/reject`, { reason }),
    getWalletTransactions: (params) => api.get('/admin/wallet/transactions', { params }),
    getAudit: (params) => api.get('/admin/audit', { params }),
    /** RC photos are admin-only files; fetch with auth and open as a blob. */
    getRcFile: (path) => api.get(path.replace(/^\/api/, ''), { responseType: 'blob' }),
    // Two-factor (Google Authenticator)
    mfaStatus: () => api.get('/admin/2fa/status'),
    mfaSetup: () => api.post('/admin/2fa/setup'),
    mfaEnable: (code) => api.post('/admin/2fa/enable', { code }),
    mfaVerify: (code) => api.post('/admin/2fa/verify', { code }),
    mfaDisable: (code) => api.post('/admin/2fa/disable', { code }),
    mfaBackupCodes: (code) => api.post('/admin/2fa/backup-codes', { code }),
    resetUserMfa: (id) => api.post(`/admin/users/${id}/2fa/reset`),
    // Host earnings & stuck top-ups
    getEarnings: (status) => api.get('/admin/earnings', { params: { status: status || undefined } }),
    releaseDueEarnings: () => api.post('/admin/earnings/release-due'),
    releaseEarning: (id, note) => api.post(`/admin/earnings/${id}/release`, { note }),
    holdEarning: (id, note) => api.post(`/admin/earnings/${id}/hold`, { note }),
    getStuckTopups: () => api.get('/admin/wallet/stuck-topups'),
    recheckTopup: (id) => api.post(`/admin/wallet/topups/${id}/recheck`),
    recheckAllTopups: () => api.post('/admin/wallet/topups/recheck-all'),
    // Reports & disputes
    getReports: (params) => api.get('/admin/reports', { params }),
    getReport: (id) => api.get(`/admin/reports/${id}`),
    replyReport: (id, body) => api.post(`/admin/reports/${id}/messages`, { body }),
    updateReport: (id, data) => api.patch(`/admin/reports/${id}`, data),
    // Moderation
    getTripChat: (tripId) => api.get(`/admin/trips/${tripId}/chat`),
    deleteMessage: (id) => api.delete(`/admin/messages/${id}`),
    deleteAnnouncement: (id) => api.delete(`/admin/announcements/${id}`),
    editListing: (id, data) => api.patch(`/admin/rentals/listings/${id}/details`, data),
    setVehicleImages: (id, images) => api.patch(`/admin/vehicles/${id}/images`, { images }),
    // Broadcasts & search
    previewBroadcast: (data) => api.post('/admin/broadcasts/preview', data),
    sendBroadcast: (data) => api.post('/admin/broadcasts', data),
    getBroadcasts: () => api.get('/admin/broadcasts'),
    search: (q) => api.get('/admin/search', { params: { q } }),
    // Offers: rental discounts and wallet credits
    getOffers: () => api.get('/admin/offers'),
    previewOffer: (data) => api.post('/admin/offers/preview', data),
    createOffer: (data) => api.post('/admin/offers', data),
    endOffer: (id) => api.post(`/admin/offers/${id}/end`),
};

export const blogApi = {
    posts: (page) => api.get('/blog/posts', { params: { page } }),
    post: (id) => api.get('/blog/posts/' + encodeURIComponent(id)),
    submissions: () => api.get('/blog/submissions'),
    submit: (draft) => api.post('/blog/submissions', draft),
    reviewQueue: (status, page) => api.get('/admin/blog/posts', { params: { status, page } }),
    review: (id, action) => api.patch('/admin/blog/posts/' + encodeURIComponent(id), { action }),
};

export const pricingApi = {
    getPremiumBanner: () => api.get('/pricing/premium-banner'),
};

export const premiumSubscriptionApi = {
    getMine: () => api.get('/premium-subscriptions/me'),
    startCashfreeCheckout: () => api.post('/premium-subscriptions/checkout/cashfree'),
    confirmCashfreeCheckout: () => api.post('/premium-subscriptions/confirm/cashfree'),
    cancel: () => api.post('/premium-subscriptions/cancel'),
};

export const offersApi = {
    // Rental discounts sent to me that I can still use
    mine: () => api.get('/offers/mine'),
};

export const reportsApi = {
    options: () => api.get('/reports/options'),
    mine: () => api.get('/reports/mine'),
    get: (id) => api.get(`/reports/${id}`),
    create: (data) => api.post('/reports', data),
    reply: (id, body) => api.post(`/reports/${id}/messages`, { body }),
    uploadEvidence: (file) => {
        const form = new FormData();
        form.append('image', file);
        return api.post('/reports/evidence', form, { timeout: 60000 });
    },
    /** Evidence photos are private; fetch with auth as a blob. */
    evidenceBlob: (url) => api.get(url.replace(/^\/api/, ''), { responseType: 'blob' }),
};

export const aviationApi = {
    aircraft: () => api.get('/aviation/aircraft'),
    enquire: (id, data) => api.post(`/aviation/aircraft/${id}/inquiries`, data),
    mine: () => api.get('/aviation/inquiries/my'),
    cancel: (id) => api.patch(`/aviation/inquiries/${id}/cancel`, {}),
    reviews: () => api.get('/admin/aviation'),
    review: (vehicleId, data) => api.patch(`/admin/aviation/${vehicleId}/review`, data),
    document: (vehicleId, kind) => api.get(`/admin/aviation/${vehicleId}/documents/${kind}`, { responseType: 'blob' }),
};
