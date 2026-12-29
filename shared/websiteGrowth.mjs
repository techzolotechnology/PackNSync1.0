export const GROWTH_EVENTS = {
    landing: 'Landing visits',
    planner_opened: 'Planner opened from home',
    planner_viewed: 'Group-trip planner screen views',
    trip_draft_started: 'Trip drafts started',
    android_store_opened: 'Android store listing opens',
    splitter_opened: 'Splitter opened from home',
    trip_created: 'Trips created',
    signup_otp_started: 'Registration OTP requested',
    signup_verified: 'Registration OTP verified',
    trip_join_requested: 'Join requests sent (pending approval)',
    trip_share_opened: 'Trip shares opened',
    invite_opened: 'Valid trip invites opened',
    invite_accepted: 'Trip invites accepted',
    split_completed: 'Expense splits completed',
    split_share_opened: 'Expense shares opened',
    split_link_opened: 'Shared expense splits opened',
    rental_search: 'Rental searches',
    rental_no_results: 'Rental searches with no results',
    booking_started: 'Rental booking started',
    booking_requested: 'Rental booking requests sent',
    budget_readiness_opened: 'Budget fit opened',
    budget_readiness_saved: 'Budget fit responses saved',
    trip_join_completed: 'Trip joins completed',
    rental_detail_opened: 'Rental details opened',
    inspection_started: 'Vehicle inspections opened',
    inspection_evidence_submitted: 'Inspection evidence submissions',
    inspection_both_sides_confirmed: 'Bilateral inspections completed',
    inspection_dispute_opened: 'Inspection disputes opened',
};

export const GROWTH_SOURCES = [
    'Direct', 'Google', 'Search', 'AI search', 'WhatsApp', 'LinkedIn', 'Instagram', 'App',
    'Community', 'SEO', 'Referral', 'Social', 'Partner', 'Trip invite', 'Shared split', 'Other referral',
];

export const GROWTH_LANDINGS = [
    'Home', 'Trips', 'Trip details', 'Trip planner', 'Expense splitter', 'Expense guide',
    'Coorg guide', 'Thailand guide', 'Planning checklist', 'Other guide', 'Destinations', 'Trip date poll', 'Blog', 'Rentals', 'Host app', 'Other',
];

export const GROWTH_MARKETS = [
    'Any location', 'Other location', 'Bengaluru', 'Delhi', 'Goa', 'Mumbai', 'Pune',
    'Haryana', 'Chandigarh', 'Faridabad', 'Gurugram', 'Karnal', 'Panipat', 'Safidon', 'Sonipat',
    'Jind', 'Gohana', 'Kurukshetra', 'Kaithal', 'Ambala', 'Rohtak', 'Hisar', 'Panchkula',
];

// The draft channels are also the allowlisted campaign attribution sources.
export const GROWTH_CAMPAIGN_SOURCES = ['SEO', 'Community', 'Referral', 'Social'];
export const GROWTH_CAMPAIGN_TARGETS = [
    '/', '/trips/', '/trips/create/', '/tools/trip-cost-splitter/',
    '/guides/group-trip-planning-checklist-india/',
    '/guides/how-to-split-trip-expenses-with-friends/',
];
export const GROWTH_CAMPAIGN_EVENTS = [
    'landing', 'planner_opened', 'planner_viewed', 'trip_draft_started', 'signup_otp_started',
    'signup_verified', 'trip_created', 'trip_join_requested', 'trip_join_completed',
    'invite_accepted', 'split_completed', 'trip_share_opened', 'android_store_opened',
];
export const isCampaignKey = (value) => typeof value === 'string'
    && /^[a-z0-9][a-z0-9_-]{1,59}$/.test(value)
    && !/(?:^|[-_])(?:91[-_]?)?[6-9](?:[-_]?\d){9}(?:$|[-_])/.test(value);
export const campaignAttribution = (value, source) =>
    isCampaignKey(value) && GROWTH_CAMPAIGN_SOURCES.includes(source) ? value : null;

export function parseGrowthEvent(value) {
    const { event, source, landing, market, vehicle } = value ?? {};
    if (typeof event !== 'string' || !Object.hasOwn(GROWTH_EVENTS, event) || !GROWTH_SOURCES.includes(source)
        || !GROWTH_LANDINGS.includes(landing)) return null;

    if (event === 'rental_search' || event === 'rental_no_results') {
        if (!GROWTH_MARKETS.includes(market) || !['car', 'bike'].includes(vehicle)) return null;
        return { event, source, landing, market, vehicle };
    }

    const campaign = GROWTH_CAMPAIGN_EVENTS.includes(event) ? campaignAttribution(value?.campaign, source) : null;
    return { event, source, landing, market: '', vehicle: '', ...(campaign ? { campaign } : {}) };
}
