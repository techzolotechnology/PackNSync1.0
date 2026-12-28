import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { authApi, resetAuthSessionGeneration, getAuthSessionGeneration } from '../api/index.js';
import { isTransientNetworkError } from '../utils/apiResilience.js';

const SAFE_AUTH_FIELDS = [
    'id', 'name', 'email', 'phoneNumber', 'avatarUrl', 'bio', 'city', 'languages',
    'interests', 'emergencyContact', 'drivingYears', 'travelStyle', 'role',
    'referralCode', 'referredById', 'totpEnabled', 'isBanned', 'createdAt', 'updatedAt',
    'isPremium', 'premiumFeatures',
];
const safeStoredUser = (user) => user && typeof user === 'object'
    ? Object.fromEntries(SAFE_AUTH_FIELDS.filter(key => Object.hasOwn(user, key)).map(key => [key, user[key]]))
    : null;

export const useAuthStore = create(
    persist(
        (set, get) => ({
            user: null,
            accessToken: null,
            isLoading: false,

            setUser: (user, accessToken) => {
                resetAuthSessionGeneration();
                if (accessToken) localStorage.setItem('access_token', accessToken);
                set({ user: safeStoredUser(user), accessToken });
            },

            requestOtp: async (data) => {
                set({ isLoading: true });
                try {
                    const res = await authApi.requestOtp(data);
                    return {
                        success: true,
                        message: res.data?.message,
                        channel: res.data?.channel,
                    };
                } catch (err) {
                    const timedOut = err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '');
                    const network = isTransientNetworkError(err);
                    return {
                        success: false,
                        message:
                            err.response?.data?.message ||
                            (timedOut
                                ? 'OTP request timed out. Please try again in a moment.'
                                : network
                                    ? 'Could not reach the PickAndSync API. Please make sure the Render backend is live and allowed for this website.'
                                    : 'Failed to request OTP.'),
                    };
                } finally {
                    set({ isLoading: false });
                }
            },

            verifyOtp: async (data) => {
                set({ isLoading: true });
                try {
                    const res = await authApi.verifyOtp(data);
                    const { user, accessToken } = res.data;
                    resetAuthSessionGeneration();
                    localStorage.setItem('access_token', accessToken);
                    set({ user: safeStoredUser(user), accessToken });
                    return { success: true };
                } catch (err) {
                    return { success: false, message: err.response?.data?.message || 'Invalid OTP.' };
                } finally {
                    set({ isLoading: false });
                }
            },

            logout: async () => {
                const generation = resetAuthSessionGeneration();
                try { await authApi.logout(); } catch { }
                if (generation !== getAuthSessionGeneration()) return;
                resetAuthSessionGeneration();
                localStorage.removeItem('access_token');
                set({ user: null, accessToken: null });
            },

            fetchMe: async () => {
                const token = localStorage.getItem('access_token');
                if (!token) {
                    set({ user: null, accessToken: null });
                    return;
                }
                try {
                    const res = await authApi.me();
                    set({ user: safeStoredUser(res.data.user), accessToken: localStorage.getItem('access_token') });
                } catch (err) {
                    // A cold start or dropped connection is not a sign-out.
                    const status = err.response?.status;
                    const authFailed = status === 401 || status === 403;
                    if (!authFailed && (isTransientNetworkError(err) || !status)) return;
                    resetAuthSessionGeneration();
                    localStorage.removeItem('access_token');
                    set({ user: null, accessToken: null });
                }
            },

            isAuthenticated: () => !!get().user,
        }),
        {
            name: 'auth-storage',
            version: 1,
            migrate: (saved) => ({ user: safeStoredUser(saved?.user), accessToken: saved?.accessToken ?? null }),
            partialize: (state) => ({ user: safeStoredUser(state.user), accessToken: state.accessToken }),
        }
    )
);
