import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inventoryPath = path.join(root, 'docs', 'phase2-api-route-inventory.md');
const outputPath = process.argv[2];
const targetUrl = process.env.ZAP_TARGET_URL || 'http://127.0.0.1:5077';

if (!outputPath) {
    console.error('Usage: node security-tests/generate-zap-readonly-openapi.mjs <output.json>');
    process.exit(2);
}

const parsedTarget = new URL(targetUrl);
if (parsedTarget.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsedTarget.hostname)) {
    console.error('Refusing to generate a scan definition for a non-loopback target.');
    process.exit(2);
}

const inventory = fs.readFileSync(inventoryPath, 'utf8');
const routes = inventory.split(/\r?\n/)
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells[1] === 'GET' && cells[2]?.replaceAll('`', '').startsWith('/api/'))
    .map((cells) => cells[2].replaceAll('`', ''));

if (!routes.length) throw new Error('No API GET routes were found in the route inventory.');

const paths = {};
let operationIndex = 0;
for (const route of routes) {
    const openApiRoute = route.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, '{$1}');
    const parameters = [...openApiRoute.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g)]
        .map(([, name]) => ({
            name,
            in: 'path',
            required: true,
            schema: { type: 'string' },
            example: '00000000-0000-4000-8000-000000000000',
        }));
    paths[openApiRoute] ||= {};
    paths[openApiRoute].get = {
        operationId: `read_${++operationIndex}`,
        summary: 'Read-only route inventory probe',
        ...(parameters.length ? { parameters } : {}),
        responses: { default: { description: 'API response' } },
    };
}

const specification = {
    openapi: '3.0.1',
    info: { title: 'PickAndSync local read-only API scan surface', version: '1.0.0' },
    servers: [{ url: targetUrl }],
    paths,
};

fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
fs.writeFileSync(path.resolve(outputPath), `${JSON.stringify(specification, null, 2)}\n`, 'utf8');
console.log(`Wrote ${Object.keys(paths).length} GET paths from ${routes.length} inventory rows to ${path.resolve(outputPath)}.`);
