export const BLOG_INDEX = {
    heading: 'PickAndSync Travel Blog',
    title: 'Travel Blog – Group Trips, Rentals & Budgets | PickAndSync',
    description: 'Read practical guides for solo and group travellers in India, from finding travel companions to renting a vehicle and splitting trip costs.',
};

export const SOLO_TRAVEL_POST = {
    path: '/blog/best-group-travel-companies-for-solo-travellers-india/',
    heading: 'Best Group Travel Companies for Single Travellers in India – Discover PickAndSync',
    title: 'Best Group Travel Companies for Solo Travellers | PickAndSync',
    description: 'Discover the best group travel platform for solo travellers in India. Find travel companions, rent a vehicle and split travel expenses with PickAndSync.',
    published: '2026-12-07',
    updated: '2026-12-11',
    readMinutes: 13,
    image: '/images/stock/trip-road.jpg',
};

export function soloTravelJsonLd(url) {
    return {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: SOLO_TRAVEL_POST.heading,
        description: SOLO_TRAVEL_POST.description,
        image: new URL(SOLO_TRAVEL_POST.image, url).href,
        datePublished: SOLO_TRAVEL_POST.published,
        dateModified: SOLO_TRAVEL_POST.updated,
        mainEntityOfPage: url,
        author: { '@type': 'Organization', name: 'PickAndSync' },
        publisher: { '@type': 'Organization', name: 'PickAndSync' },
    };
}
