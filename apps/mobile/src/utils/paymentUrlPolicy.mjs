const hostOf = (url) => (/^https?:\/\/([^/?#:]+)/i.exec(url)?.[1] || '').toLowerCase().replace(/^www\./, '');
const pathOf = (url) => (/^https?:\/\/[^/?#]+([^?#]*)/i.exec(url)?.[1] || '/').replace(/\/+$/, '') || '/';
const orderIdOf = (url) => {
  const match = /[?&]order_id=([^&#]+)/.exec(url);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
};

/** Keep Cashfree and issuer HTTPS redirects in the WebView, but reject downgrade redirects. */
export function classifyPaymentUrl(url, site) {
  const value = String(url || '');
  if (/^packandsync:/i.test(value)) return { action: 'close', orderId: orderIdOf(value) };
  if (/^(about|data|blob|javascript):/i.test(value)) return { action: 'allow' };
  if (/^http:/i.test(value)) return { action: 'block' };
  if (!/^https:/i.test(value)) return { action: 'external' };
  if (hostOf(value) === hostOf(site)) {
    const orderId = orderIdOf(value);
    const path = pathOf(value);
    if (orderId && (path === '/pay/done' || path === '/wallet')) return { action: 'done', orderId };
  }
  return { action: 'allow' };
}
