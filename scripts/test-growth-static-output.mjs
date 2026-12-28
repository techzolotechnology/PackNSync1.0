import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const out=resolve(process.argv[2] || 'frontend/dist');
const read=(file)=>readFile(resolve(out,file),'utf8');
const guide=await read('guides/group-trip-planning-checklist-india/index.html');
const planner=await read('trips/create/index.html');
const fallback=await read('404.html');
const sitemap=await read('sitemap.xml');
assert.match(guide, /rel="canonical" href="https:\/\/pickandsync\.com\/guides\/group-trip-planning-checklist-india\/"/);
assert.match(planner, /rel="canonical" href="https:\/\/pickandsync\.com\/trips\/create\/"/);
assert.match(guide, /googletagmanager\.com\/gtm\.js/);
assert.match(fallback, /name="robots" content="noindex, nofollow"/);
assert.doesNotMatch(fallback, /googletagmanager\.com\/gtm\.js/);
assert.match(fallback, /src="\/assets\//);
assert.ok(sitemap.includes('https://pickandsync.com/guides/group-trip-planning-checklist-india/'));
assert.doesNotMatch(sitemap,/utm_campaign|\?invite=/);
console.log('Static growth routes, sitemap and private-safe deep-link fallback verified.');
