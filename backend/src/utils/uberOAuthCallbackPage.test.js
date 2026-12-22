import { describe, expect, it, vi } from 'vitest';
import { sendUberOAuthCallbackPage } from './uberOAuthCallbackPage.js';

describe('Uber OAuth callback response page', () => {
    it('escapes provider errors in HTML and JavaScript and uses a nonce-only script policy', () => {
        const response = {
            status: vi.fn().mockReturnThis(),
            set: vi.fn().mockReturnThis(),
            type: vi.fn().mockReturnThis(),
            send: vi.fn().mockReturnThis(),
        };
        const reason = '</script><img src=x onerror=alert(1)>&"\u2028';
        sendUberOAuthCallbackPage(response, { type: 'UBER_FAILED', reason, status: 400 });

        const html = response.send.mock.calls[0][0];
        const headers = response.set.mock.calls[0][0];
        const nonce = html.match(/<script nonce="([^"]+)">/)?.[1];
        expect(response.status).toHaveBeenCalledWith(400);
        expect(response.type).toHaveBeenCalledWith('html');
        expect(html).not.toContain('<img src=x');
        expect(html).not.toContain('</script><img');
        expect(html).toContain('\\u003c/script\\u003e');
        expect(html).toContain('&lt;/script&gt;');
        expect(nonce).toBeTruthy();
        expect(headers['Content-Security-Policy']).toContain(`script-src 'nonce-${nonce}'`);
        expect(headers['Content-Security-Policy']).toContain("form-action 'none'");
        expect(headers['Content-Security-Policy']).not.toContain('unsafe-inline');
        expect(headers['Cache-Control']).toBe('no-store, max-age=0');
    });
});
