import { API_BASE_URL } from '../config/backend.js';
import { GROWTH_MARKETS, campaignAttribution, parseGrowthEvent } from '../../../shared/websiteGrowth.mjs';

const KEY = 'pns.website-growth';
const VISIT_WINDOW = 30 * 60 * 1000;
const campaignSources = new Map([
    ['google', 'Google'], ['whatsapp', 'WhatsApp'], ['linkedin', 'LinkedIn'],
    ['instagram', 'Instagram'], ['community', 'Community'], ['partner', 'Partner'],
    ['seo', 'SEO'], ['referral', 'Referral'], ['social', 'Social'],
]);
let attribution;

function visitSource(url, referrer) {
    if (url.pathname.startsWith('/trips/') && url.searchParams.has('invite')) return 'Trip invite';
    if (url.pathname.startsWith('/tools/trip-cost-splitter')
        && url.searchParams.get('utm_source') === 'shared-split') return 'Shared split';
    const campaign = campaignSources.get(url.searchParams.get('utm_source')?.toLowerCase());
    if (campaign) return campaign;
    if (!referrer) return 'Direct';

    let hostname;
    try { hostname = new URL(referrer).hostname; } catch { return 'Other referral'; }
    if (hostname === url.hostname) return 'Direct';
    if (/^(www\.)?google\.(com|co\.in|[a-z]{2})$/.test(hostname)) return 'Google';
    if (/(^|\.)(bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(hostname)) return 'Search';
    if (/(^|\.)(chatgpt\.com|perplexity\.ai|copilot\.microsoft\.com|gemini\.google\.com)$/.test(hostname)) return 'AI search';
    if (/(^|\.)(whatsapp\.com|wa\.me)$/.test(hostname)) return 'WhatsApp';
    if (/(^|\.)linkedin\.com$/.test(hostname)) return 'LinkedIn';
    if (/(^|\.)instagram\.com$/.test(hostname)) return 'Instagram';
    return 'Other referral';
}

function landingPage(pathname) {
    const path = pathname.replace(/\/$/, '');
    if (!path) return 'Home';
    if (path === '/trips') return 'Trips';
    if (path === '/trips/create') return 'Trip planner';
    if (path.startsWith('/trips/')) return 'Trip details';
    if (path === '/tools/trip-cost-splitter') return 'Expense splitter';
    if (path === '/tools/trip-pakki-hai') return 'Trip date poll';
    if (path === '/destinations' || path.startsWith('/destinations/')) return 'Destinations';
    if (path === '/guides/how-to-split-trip-expenses-with-friends') return 'Expense guide';
    if (path === '/guides/group-trip-planning-checklist-india') return 'Planning checklist';
    if (path === '/guides/coorg-trip-from-bangalore-with-friends') return 'Coorg guide';
    if (path === '/guides/thailand-group-trip-from-india-checklist') return 'Thailand guide';
    if (path === '/guides' || path.startsWith('/guides/')) return 'Other guide';
    if (path === '/rentals' || path.startsWith('/rentals/')) return 'Rentals';
    if (path === '/blog' || path.startsWith('/blog/')) return 'Blog';
    return 'Other';
}

export function rentalGrowthMarket(location) {
    const city = location?.split(',')[0].trim().toLowerCase();
    if (!city) return 'Any location';
    if (city === 'bangalore') return 'Bengaluru';
    if (city === 'gurgaon') return 'Gurugram';
    return GROWTH_MARKETS.find((market) => market.toLowerCase() === city) || 'Other location';
}

const privacyRequested = () => Boolean(navigator.globalPrivacyControl
    || navigator.doNotTrack === '1' || window.doNotTrack === '1');

function clearAttribution() {
    attribution = undefined;
    try { sessionStorage.removeItem(KEY); } catch { /* Storage may be blocked. */ }
}

export function trackWebsiteEvent(event, details) {
    if (privacyRequested()) { clearAttribution(); return; }
    if (!attribution) return;
    const { source, landing, campaign } = attribution;
    const payload = parseGrowthEvent({ event, source, landing, campaign, market: details?.market, vehicle: details?.vehicle });
    if (!payload) return;
    void fetch(`${API_BASE_URL}/website-growth`, {
        method: 'POST',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify(payload),
    }).catch(() => {});
}

export function initializeWebsiteGrowth() {
    attribution = undefined;
    if (window.location.protocol === 'file:' || privacyRequested()) { clearAttribution(); return; }

    const url = new URL(window.location.href);
    if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return;
    const source = visitSource(url, document.referrer);
    const explicitSource = url.searchParams.has('utm_source') || source === 'Trip invite';
    const campaign = campaignAttribution(url.searchParams.get('utm_campaign'), source);
    const now = Date.now();
    try {
        const previous = JSON.parse(sessionStorage.getItem(KEY) || 'null');
        const safePrevious = previous && parseGrowthEvent({ ...previous, event: 'landing' });
        if (safePrevious && Number.isFinite(previous.startedAt) && previous.startedAt <= now
            && now - previous.startedAt < VISIT_WINDOW
            && (!explicitSource || (previous.source === source && (safePrevious.campaign || null) === campaign))) {
            attribution = { source: safePrevious.source, landing: safePrevious.landing,
                campaign: safePrevious.campaign || null, startedAt: previous.startedAt };
            return;
        }
    } catch { /* Storage may be unavailable. */ }

    attribution = { source, landing: landingPage(url.pathname), campaign, startedAt: now };
    try { sessionStorage.setItem(KEY, JSON.stringify(attribution)); } catch { /* Storage may be unavailable. */ }
    trackWebsiteEvent('landing');
}
