/**
 * GitHub Pages has no server rewrite for SPAs.
 * Copy dist/index.html into each client route folder so deep links return HTTP 200.
 *
 * Each copy gets that route's title, description, canonical, Open Graph and
 * robots tags baked in (from frontend/src/seo/seoConfig.js), so crawlers and
 * link previews see the right metadata without running JavaScript.
 * Also writes dist/sitemap.xml from the same config.
 */
import fs from 'fs';
import path from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'url';
import {
  DEFAULT_SEO,
  GROUP_TRIP_PLANNER,
  NOINDEX_ROUTES,
  RENTAL_CITIES,
  ROUTE_SEO,
  SITEMAP_PATHS,
  TRIP_SPLITTER_EXAMPLE,
  TRIP_SPLITTER_HEADER,
  canonicalUrl,
  citySeo,
} from '../frontend/src/seo/seoConfig.js';
import { DESTINATIONS, destinationSeo } from '../frontend/src/seo/destinations.js';
import { GUIDES, guideSeo } from '../frontend/src/seo/guides.js';
import { customerPlayStoreUrl } from '../frontend/src/config/customerApp.js';
import BlogArticleBody from '../frontend/src/components/BlogArticleBody.js';
import { BLOG_INDEX, SOLO_TRAVEL_POST, soloTravelJsonLd } from '../frontend/src/seo/blog.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const distArg = process.argv[2];
const outDir = distArg
  ? path.resolve(root, distArg)
  : path.resolve(root, 'frontend/dist');

/** Client routes without their own SEO entry; they get the default tags. */
const EXTRA_ROUTES = [
  'trips/create',
  'waitlist',
  'saved-places',
  'terms/privacy',
  'terms/service',
  'terms/rental',
];

const escapeAttr = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');
const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

function staticBody(route) {
  if (!route) {
    return `<main class="container guide-article home-seo-content">
      <h1>Plan group trips with friends.</h1>
      <p class="dst-lead">Plan a trip with friends, coordinate the details, split shared expenses, and find self-drive cars, bikes or scooters from local hosts across India.</p>
      <p><a href="/trips/">Browse group trips</a> · <a href="/tools/trip-cost-splitter/">Split trip costs for free</a> · <a href="/rentals/">Explore vehicle rentals</a></p>
      <section><h2>Plan a group trip with friends</h2>
        <p>Create a shared plan, invite your group, coordinate the itinerary and keep trip details together. Explore the <a href="/trips/">group trip planner</a> or start with the <a href="/guides/group-trip-planning-checklist-india/">group trip planning checklist</a>.</p>
      </section>
      <section><h2>Split travel expenses clearly</h2>
        <p>Add shared costs and see who owes whom with the <a href="/tools/trip-cost-splitter/">free trip cost splitter</a>. No account is needed to try the calculator.</p>
      </section>
      <section><h2>Find cars, bikes and scooters for your trip</h2>
        <p>Browse local vehicle listings and check dates before requesting a booking. See <a href="/rentals/bangalore/">Bangalore rentals</a>, <a href="/rentals/haryana/">Haryana rentals</a>, or <a href="/rentals/">all rental locations</a>.</p>
      </section>
      <p>Read the <a href="/blog/">PickAndSync Travel Blog</a> for more trip planning and rental advice.</p>
      <p>PickAndSync is operated by TECHZOLO TECHNOLOGIES LLP. Travelers can explore the <a href="${escapeAttr(customerPlayStoreUrl('home'))}">PickAndSync Android app</a>; vehicle owners can learn about <a href="/become-a-host/">hosting a vehicle</a>.</p>
    </main>`;
  }

  if (route === 'blog') {
    return `<main class="dst-page page-atmosphere"><div class="container blog-wide">
      <header class="dst-header"><h1>${escapeHtml(BLOG_INDEX.heading)}</h1><p class="dst-lead">${escapeHtml(BLOG_INDEX.description)}</p></header>
      <a class="guide-list-item blog-feature" href="${escapeAttr(SOLO_TRAVEL_POST.path)}">
        <img src="${escapeAttr(SOLO_TRAVEL_POST.image)}" alt="" />
        <div class="blog-feature-copy"><h2>${escapeHtml(SOLO_TRAVEL_POST.heading)}</h2><p>${escapeHtml(SOLO_TRAVEL_POST.description)}</p></div>
      </a>
    </div></main>`;
  }

  if (route === SOLO_TRAVEL_POST.path.slice(1, -1)) {
    const post = SOLO_TRAVEL_POST;
    return `<main class="dst-page page-atmosphere"><article class="container guide-article blog-wide">
      <nav class="dst-crumbs" aria-label="Breadcrumb"><a href="/blog/">Blog</a> / Solo travel</nav>
      <header><h1>${escapeHtml(post.heading)}</h1></header>
      <img class="blog-cover" src="${escapeAttr(post.image)}" alt="" />
      ${renderToStaticMarkup(createElement(BlogArticleBody))}
    </article></main>`;
  }

  const guide = GUIDES.find((item) => `guides/${item.slug}` === route);
  if (guide) {
    const sections = guide.sections.map((section) => `<section class="guide-section">
      <h2>${escapeHtml(section.heading)}</h2>
      ${(section.paragraphs || []).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n')}
      ${section.list ? `<ul>${section.list.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
      ${section.steps ? `<ol>${section.steps.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ol>` : ''}
      ${section.link ? `<p><a href="${escapeAttr(section.link.to)}">${escapeHtml(section.link.label)}</a></p>` : ''}
    </section>`).join('\n');
    return `<div class="dst-page page-atmosphere"><article class="container guide-article">
      <header><h1>${escapeHtml(guide.title)}</h1><p class="dst-lead">${escapeHtml(guide.intro)}</p></header>
      ${sections}
      <p><a href="${escapeAttr(guide.cta.to)}">${escapeHtml(guide.cta.label)}</a></p>
      <p><a href="/trips/create/">Create a group trip</a> · <a href="/trips/">Explore the group trip planner</a></p>
    </article></div>`;
  }

  if (route === 'trips') {
    return `<main class="container guide-article"><h1>${escapeHtml(GROUP_TRIP_PLANNER.title)}</h1>
      <p class="dst-lead">${escapeHtml(GROUP_TRIP_PLANNER.intro)}</p>
      <section><h2>How to plan a shared group trip</h2><ol>${GROUP_TRIP_PLANNER.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol></section>
      <p>${GROUP_TRIP_PLANNER.links.map((link) => `<a href="${escapeAttr(link.to)}">${escapeHtml(link.label)}</a>`).join(' · ')}</p>
      <section><h2>Find travel companions for an open trip</h2>
        <p>Browse trips posted by travelers, review the plan, and request to join when it suits your dates and destination.</p>
      </section>
      <section><h2>Plan the itinerary and split trip costs</h2>
        <p>Keep trip details and shared expenses with the group. Try the <a href="/tools/trip-cost-splitter/">free trip cost splitter</a> to see who owes whom.</p>
      </section>
    </main>`;
  }

  if (route === 'destinations') {
    const regions = [...new Set(DESTINATIONS.map((d) => d.region))];
    return `<main class="container guide-article"><h1>International Group Trips from India</h1>
      <p class="dst-lead">Pick a destination, plan the itinerary, find travel buddies and split shared costs with friends.</p>
      ${regions.map((region) => `<section><h2>${escapeHtml(region)}</h2><ul>${DESTINATIONS.filter((d) => d.region === region).map((d) => `<li><a href="/destinations/${escapeAttr(d.slug)}/">${escapeHtml(d.name)}</a> · ${escapeHtml(d.idealDays)}</li>`).join('')}</ul></section>`).join('')}
      <p><a href="/trips/">Explore the group trip planner</a></p></main>`;
  }
  const destination = DESTINATIONS.find((item) => `destinations/${item.slug}` === route);
  if (destination) {
    return `<main class="container guide-article"><h1>${escapeHtml(destination.name)} Group Trips from India</h1>
      <p class="dst-lead">${escapeHtml(destination.intro)}</p>
      <section><h2>Plan your group trip</h2><p>Best time: ${escapeHtml(destination.bestTime)}. Ideal trip length: ${escapeHtml(destination.idealDays)}.</p><p>Check current entry rules for Indian passports before booking.</p></section>
      <section><h2>Things to do together</h2><ul>${destination.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul><p>${escapeHtml(destination.groupTip)}</p></section>
      ${destination.relatedGuide ? `<p><a href="${escapeAttr(destination.relatedGuide.path)}">${escapeHtml(destination.relatedGuide.title)}</a></p>` : ''}
      <p><a href="/destinations/">International group trips</a> · <a href="/trips/">Group trip planner</a> · <a href="/tools/trip-cost-splitter/">Split travel costs</a></p></main>`;
  }

  if (route === 'rentals') {
    return `<main class="container guide-article">
      <h1>Find self-drive cars, bikes and scooters</h1>
      <p class="dst-lead">Choose a pickup location and travel dates to see listings from local hosts. Check the price, documents and rental terms before requesting a booking.</p>
      <p><a href="/rentals/bangalore/">Search Bengaluru rentals</a> · <a href="/rentals/haryana/">Search Haryana rentals</a> · <a href="/tools/trip-cost-splitter/">Split rental costs with friends</a></p>
    </main>`;
  }

  const city = RENTAL_CITIES.find((item) => `rentals/${item.slug}` === route);
  if (city) {
    return `<main class="container guide-article"><h1>Self Drive Car Rental in ${escapeHtml(city.name)}</h1>
      <p class="dst-lead">${escapeHtml(city.intro)}</p>
      <p>Browse available cars, bikes and scooters, compare daily prices, and choose dates before requesting a booking.</p>
      ${city.getaways?.length ? `<h2>Popular drives from ${escapeHtml(city.name)}</h2><ul>${city.getaways.map((place) => `<li>${escapeHtml(place.name)}${place.km ? ` — about ${escapeHtml(place.km)} km` : ''}</li>`).join('')}</ul>` : ''}
      <p><a href="/trips/">Plan a group trip</a> · <a href="/tools/trip-cost-splitter/">Split the trip costs</a> · <a href="/become-a-host/">List your vehicle</a></p>
    </main>`;
  }

  return '';
}

function seoFor(route) {
  if (ROUTE_SEO[route]) return { ...ROUTE_SEO[route], noindex: false };
  const city = RENTAL_CITIES.find((c) => `rentals/${c.slug}` === route);
  if (city) return { ...citySeo(city), noindex: false };
  const destination = DESTINATIONS.find((d) => `destinations/${d.slug}` === route);
  if (destination) return { ...destinationSeo(destination), noindex: false };
  const guide = GUIDES.find((g) => `guides/${g.slug}` === route);
  if (guide) return { ...guideSeo(guide), noindex: false };
  if (route.startsWith('terms/')) return { ...ROUTE_SEO.terms, noindex: false };
  return { ...DEFAULT_SEO, noindex: NOINDEX_ROUTES.includes(route) };
}

function replaceTag(html, pattern, replacement, route) {
  if (!pattern.test(html)) {
    throw new Error(`index.html is missing a tag matching ${pattern} (needed for /${route})`);
  }
  return html.replace(pattern, replacement);
}

function withSeo(html, route) {
  const { title, description, noindex } = seoFor(route);
  const url = canonicalUrl(route);
  const t = escapeAttr(title);
  const d = escapeAttr(description);

  let out = html;
  if (!route) {
    const cloudName = process.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
    const heroId = process.env.VITE_HERO_VIDEO_ID?.trim() || 'packandsync/hero-bg';
    if (/^[a-zA-Z0-9_-]+$/.test(cloudName || '') && /^[a-zA-Z0-9/_-]+$/.test(heroId)) {
      const poster = `https://res.cloudinary.com/${cloudName}/video/upload/so_1,w_1280,q_auto,f_auto/${heroId}.jpg`;
      const preload = `<link rel="preconnect" href="https://res.cloudinary.com" crossorigin />\n    <link rel="preload" as="image" fetchpriority="high" href="${poster}" />`;
      out = replaceTag(out, /<\/head>/, `${preload}\n  </head>`, route);
    }
  }
  out = replaceTag(out, /<title>[\s\S]*?<\/title>/, `<title>${t}</title>`, route);
  out = replaceTag(out, /<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${d}" />`, route);
  out = replaceTag(out, /<meta name="robots" content="[^"]*"\s*\/?>/, `<meta name="robots" content="${noindex ? 'noindex, nofollow' : 'index, follow'}" />`, route);
  out = replaceTag(out, /<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`, route);
  out = replaceTag(out, /<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${t}" />`, route);
  out = replaceTag(out, /<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${d}" />`, route);
  out = replaceTag(out, /<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${url}" />`, route);
  out = replaceTag(out, /<meta name="twitter:title" content="[^"]*"\s*\/?>/, `<meta name="twitter:title" content="${t}" />`, route);
  out = replaceTag(out, /<meta name="twitter:description" content="[^"]*"\s*\/?>/, `<meta name="twitter:description" content="${d}" />`, route);
  if (route === 'tools/trip-pakki-hai') {
    out = replaceTag(out, /<div id="root"><\/div>/, `<div id="root"><main><h1>Trip Pakki Hai?</h1><p>${d}</p><a href="/tools/trip-cost-splitter/">Split group expenses</a></main></div>`, route);
  }
  if (route === 'tools/trip-cost-splitter') {
    const { title, kicker, intro } = TRIP_SPLITTER_HEADER;
    const header = `<main class="container"><header class="dst-header">
      <p class="dst-kicker">${escapeAttr(kicker)}</p>
      <h1>${escapeAttr(title)}</h1>
      <p class="dst-lead">${escapeAttr(intro)}</p>
    </header><section><h2>${escapeHtml(TRIP_SPLITTER_EXAMPLE.heading)}</h2><p>${escapeHtml(TRIP_SPLITTER_EXAMPLE.summary)}</p></section><p><a href="/trips/">Explore the group trip planner</a> · <a href="/guides/how-to-split-trip-expenses-with-friends/">How to split trip expenses fairly</a> · <a href="${escapeAttr(customerPlayStoreUrl('splitter'))}">Get the PickAndSync Android app</a></p></main>`;
    out = replaceTag(out, /<div id="root"><\/div>/, `<div id="root">${header}</div>`, route);
  }
  if (route === SOLO_TRAVEL_POST.path.slice(1, -1)) {
    const jsonLd = JSON.stringify(soloTravelJsonLd(url)).replace(/</g, '\\u003c');
    out = replaceTag(out, /<\/head>/, () => `    <script type="application/ld+json" id="seo-jsonld">${jsonLd}</script>\n  </head>`, route);
  }
  const body = staticBody(route);
  if (body) out = replaceTag(out, /<div id="root"><\/div>/, () => `<div id="root">${body}</div>`, route);
  const routeDepth = route ? route.split('/').length : 0;
  out = out.replace(/((?:src|href)=")\.\/(assets\/|favicon\.svg)/g, `$1${'../'.repeat(routeDepth)}$2`);
  return out;
}

function sitemapXml() {
  const urls = SITEMAP_PATHS.map((p) => {
    const { updated } = seoFor(p.replace(/^\//, ''));
    return [
      '  <url>',
      `    <loc>${canonicalUrl(p)}</loc>`,
      ...(updated ? [`    <lastmod>${updated}</lastmod>`] : []),
      '  </url>',
    ].join('\n');
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

const indexPath = path.join(outDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  console.error(`Missing ${indexPath}. Build the frontend first.`);
  process.exit(1);
}

const tagManager = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-NPPJW6D9"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag() { dataLayer.push(arguments); }
      gtag('js', new Date());
    </script>`;
const untrackedHtml = fs.readFileSync(indexPath, 'utf8').replaceAll(tagManager, '');
const html = replaceTag(
  untrackedHtml,
  /<meta charset="UTF-8"\s*\/?>/i,
  (charset) => `${charset}\n    ${tagManager}`,
  '',
);

// Dynamic trip links can contain private invite credentials. Do not load the
// third-party marketing tag in this initial fallback document. The actual
// authenticated SPA still handles group joining and the first-party anonymous
// action counts; public static landing pages retain their existing GTM tag.
const privateSafeFallback = replaceTag(
  untrackedHtml,
  /<meta name="robots" content="[^"]*"\s*\/?>/,
  '<meta name="robots" content="noindex, nofollow" />',
  '404',
);
fs.writeFileSync(path.join(outDir, '404.html'), privateSafeFallback);

const routes = [...new Set([
  ...Object.keys(ROUTE_SEO).filter(Boolean),
  ...RENTAL_CITIES.map((c) => `rentals/${c.slug}`),
  ...DESTINATIONS.map((d) => `destinations/${d.slug}`),
  ...GUIDES.map((g) => `guides/${g.slug}`),
  ...NOINDEX_ROUTES,
  ...EXTRA_ROUTES,
])];

for (const route of routes) {
  const dir = path.join(outDir, route);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), withSeo(html, route));
  console.log(`wrote ${path.relative(root, path.join(dir, 'index.html'))}`);
}

// The homepage is the main branded entry point. Include its text in the first
// response so crawlers and link previews can understand it without JS rendering.
fs.writeFileSync(indexPath, withSeo(html, ''));
console.log('wrote crawlable homepage content');

fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml());
console.log(`wrote sitemap.xml (${SITEMAP_PATHS.length} urls)`);

fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
console.log('SPA route fallbacks ready.');
