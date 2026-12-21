import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    getOrCreateWallet: vi.fn(),
    walletTransactionFindMany: vi.fn(),
    activePromoCredits: vi.fn(),
}));

vi.mock('../utils/prisma.js', () => ({ prisma: { walletTransaction: { findMany: mocks.walletTransactionFindMany } } }));
vi.mock('../utils/wallet.js', () => ({
    getOrCreateWallet: mocks.getOrCreateWallet,
    creditWallet: vi.fn(), debitWallet: vi.fn(), refundDebit: vi.fn(), markWithdrawSuccess: vi.fn(),
}));
vi.mock('../utils/promoGrants.js', () => ({ activePromoCredits: mocks.activePromoCredits }));
vi.mock('../utils/cashfree.js', () => ({
    cashfreeConfigured: vi.fn(), cashfreeMockEnabled: vi.fn(), cashfreeMode: vi.fn(),
    createPgOrder: vi.fn(), getPgOrder: vi.fn(), payoutsConfigured: vi.fn(), createPayoutTransfer: vi.fn(),
}));
vi.mock('../utils/cashfreeSubscriptions.js', () => ({ verifyCashfreeWebhook: vi.fn() }));
vi.mock('../utils/mailer.js', () => ({ sendMail: vi.fn(), emailConfigured: vi.fn() }));
vi.mock('../utils/emailTemplates.js', () => ({ walletTopupEmail: vi.fn() }));

const { getWallet, listTransactions } = await import('./wallet.controller.js');
const response = () => ({ json: vi.fn() });

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOrCreateWallet.mockResolvedValue({ id: 'own-wallet', balance: 0, promoBalance: 0, currency: 'INR' });
    mocks.activePromoCredits.mockResolvedValue([]);
    mocks.walletTransactionFindMany.mockResolvedValue([]);
});

describe('wallet read ownership and pagination', () => {
    it('ignores a caller-selected user ID when resolving the wallet', async () => {
        const res = response();
        await getWallet({ user: { id: 'signed-in-user' }, query: { userId: 'other-user' } }, res);

        expect(mocks.getOrCreateWallet).toHaveBeenCalledWith('signed-in-user');
        expect(res.json.mock.calls[0][0].data.id).toBe('own-wallet');
    });

    it('ignores a caller-selected wallet ID when listing transaction history', async () => {
        await listTransactions({ user: { id: 'signed-in-user' }, query: { walletId: 'victim-wallet', userId: 'victim' } }, response());

        expect(mocks.getOrCreateWallet).toHaveBeenCalledWith('signed-in-user');
        expect(mocks.walletTransactionFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { walletId: 'own-wallet' } }));
    });

    it.each([
        ['-500', 50], ['NaN', 50], ['0', 50], ['1000000', 100], ['7.9', 7], ['0.5', 1],
    ])('bounds transaction limit %s to %i', async (value, expected) => {
        await listTransactions({ user: { id: 'signed-in-user' }, query: { limit: value } }, response());

        expect(mocks.walletTransactionFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: expected }));
    });
});
