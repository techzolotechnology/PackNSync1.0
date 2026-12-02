import { describe, expect, it, vi } from 'vitest';
import { requireAdminMfaForAdmin } from './adminMfa.middleware.js';

describe('requireAdminMfaForAdmin', () => {
    it('keeps ordinary users on the existing profile flow', () => {
        const next = vi.fn();
        requireAdminMfaForAdmin({ user: { role: 'USER' } }, {}, next);
        expect(next).toHaveBeenCalledOnce();
        expect(next).toHaveBeenCalledWith();
    });

    it('requires an admin to complete MFA before shared profile routes', () => {
        const next = vi.fn();
        requireAdminMfaForAdmin({ user: { role: 'ADMIN', totpEnabled: false } }, {}, next);
        expect(next).toHaveBeenCalledOnce();
        expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403, errorCode: 'MFA_SETUP_REQUIRED' });
    });

    it('allows an admin with a recent MFA claim', () => {
        const next = vi.fn();
        requireAdminMfaForAdmin({
            user: { role: 'ADMIN', totpEnabled: true }, auth: { mfaAt: Date.now() },
        }, {}, next);
        expect(next).toHaveBeenCalledWith();
    });
});
