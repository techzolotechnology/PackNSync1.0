import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyCashfreeWebhook } from './cashfreeSubscriptions.js';

describe('verifyCashfreeWebhook', () => {
    const rawBody = '{"type":"PAYMENT_SUCCESS_WEBHOOK"}';
    const timestamp = '1797773670';
    const secret = 'test-only-cashfree-webhook-secret';
    const signature = createHmac('sha256', secret).update(`${timestamp}${rawBody}`).digest('base64');

    it('accepts a valid signature for the exact timestamp and raw body', () => {
        expect(verifyCashfreeWebhook(rawBody, signature, timestamp, secret)).toBe(true);
    });

    it('rejects missing, altered, and invalid signatures', () => {
        expect(verifyCashfreeWebhook(rawBody, '', timestamp, secret)).toBe(false);
        expect(verifyCashfreeWebhook(`${rawBody} `, signature, timestamp, secret)).toBe(false);
        expect(verifyCashfreeWebhook(rawBody, signature, `${timestamp}0`, secret)).toBe(false);
        expect(verifyCashfreeWebhook(rawBody, 'invalid', timestamp, secret)).toBe(false);
    });
});
