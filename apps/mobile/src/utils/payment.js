import { WEBSITE_URL } from '../backendConfig';

const CASHFREE_SDK = 'https://sdk.cashfree.com/js/v3/cashfree.js';

// JSON is valid JavaScript; escaping "<" keeps a value from closing the <script> tag.
const scriptValue = (value) => JSON.stringify(String(value)).replace(/</g, '\\u003c');

/**
 * A tiny page that hands the payment session to Cashfree's checkout. The app
 * loads it with pickandsync.com as its origin, the domain Cashfree has approved.
 */
export function checkoutHtml(paymentSessionId, mode) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#eff9ff;color:#0b2744;text-align:center}
.spin{width:38px;height:38px;margin:0 auto 14px;border:4px solid #d8efff;border-top-color:#007bff;border-radius:50%;animation:r .9s linear infinite}
@keyframes r{to{transform:rotate(360deg)}}
p{margin:0 24px;font-size:16px;line-height:1.5}
</style></head>
<body><div><div class="spin" id="spin"></div><p id="msg">Opening secure payment…</p></div>
<script src="${CASHFREE_SDK}"></script>
<script>
(function () {
  function fail(text) {
    document.getElementById('spin').style.display = 'none';
    document.getElementById('msg').textContent = text;
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', message: text }));
  }
  try {
    Cashfree({ mode: ${scriptValue(mode === 'sandbox' ? 'sandbox' : 'production')} })
      .checkout({ paymentSessionId: ${scriptValue(paymentSessionId)}, redirectTarget: '_self' })
      .then(function (result) { if (result && result.error) fail(result.error.message || 'Payment could not be started.'); });
  } catch (e) {
    fail('Could not load the secure payment page. Check your connection and try again.');
  }
})();
</script></body></html>`;
}

const UPI_SCHEMES = new Set(['upi','tez','gpay','phonepe','paytmmp','bhim','credpay','amazonpay']);
const cleanHost = hostname => String(hostname || '').toLowerCase().replace(/^www\./, '');
const parseUrl = value => { try { return new URL(value); } catch { return null; } };
const orderIdOf = (url) => {
  const match = /[?&]order_id=([^&#]+)/.exec(url);
  if (!match) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
};
const isUpiAppUrl = value => {
  const scheme=/^([a-z][a-z0-9+.-]*):/i.exec(value)?.[1]?.toLowerCase();
  return UPI_SCHEMES.has(scheme);
};

/** A return link requests server-side order verification; it never proves payment. */
export function classifyPaymentUrl(url, site = WEBSITE_URL) {
  const value = String(url || '');
  if (!value || value.length > 8000) return { action:'block' };
  if (/^packandsync:\/\/wallet(?:[/?#]|$)/i.test(value)) return { action:'close', orderId:orderIdOf(value) };
  if (value === 'about:blank') return {action:'allow'};
  if (/^intent:/i.test(value)) return parseIntentUrl(value)?.appUrl ? {action:'external'} : {action:'block'};
  if (isUpiAppUrl(value)) return {action:'external'};
  const parsed=parseUrl(value), siteUrl=parseUrl(site);
  if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password) return {action:'block'};
  if (siteUrl && cleanHost(parsed.hostname)===cleanHost(siteUrl.hostname) && parsed.port===siteUrl.port) {
    const orderId=orderIdOf(value), pathname=parsed.pathname.replace(/\/+$/,'')||'/';
    if(orderId && (pathname==='/pay/done'||pathname==='/wallet')) return {action:'done',orderId};
  }
  // Bank/3DS redirects use HTTPS; only approved non-web payment schemes leave the WebView.
  return {action:'allow'};
}

/** Translate only UPI application intents. Never launch an arbitrary Android scheme. */
export function parseIntentUrl(url) {
  const value=String(url||'');
  if(value.length>8000)return null;
  const match=/^intent:\/\/([^#]*)#Intent;(.*)end;?$/i.exec(value);
  if(!match)return null;
  const params=Object.fromEntries(match[2].split(';').filter(Boolean).map(part=>{
    const i=part.indexOf('=');return i<0?[part,'']:[part.slice(0,i),part.slice(i+1)];
  }));
  const scheme=String(params.scheme||'').toLowerCase();
  if(!UPI_SCHEMES.has(scheme))return null;
  let fallbackUrl=null;
  if(params['S.browser_fallback_url']) {
    try {const candidate=decodeURIComponent(params['S.browser_fallback_url']);const parsed=parseUrl(candidate);if(parsed?.protocol==='https:'&&!parsed.username&&!parsed.password)fallbackUrl=candidate;}catch{}
  }
  return {appUrl:`${scheme}://${match[1]}`,fallbackUrl};
}
