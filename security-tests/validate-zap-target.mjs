export function validateZapTarget(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Invalid target URL.');
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    url.protocol !== 'https:' ||
    !(hostname === 'staging.pickandsync.com' || hostname.endsWith('.staging.pickandsync.com')) ||
    url.username || url.password || url.port || url.search || url.hash
  ) {
    throw new Error('Target must be HTTPS on staging.pickandsync.com or a subdomain, without credentials, non-default port, query, or fragment.');
  }

  return `https://${hostname}${url.pathname || '/'}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(`Accepted owned staging target: ${validateZapTarget(process.argv[2] || '')}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

