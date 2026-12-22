import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inventoryPath = path.join(root, 'docs', 'phase2-api-route-inventory.md');
const scriptPath = fileURLToPath(new URL('./generate-zap-readonly-openapi.mjs', import.meta.url));
let tempDir;

afterEach(() => {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
    tempDir = undefined;
});

describe('ZAP read-only OpenAPI generator', () => {
    it('exports only inventoried GET routes and converts path parameters', () => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pns-zap-openapi-'));
        const output = path.join(tempDir, 'read-only.json');
        const run = spawnSync(process.execPath, [scriptPath, output], { encoding: 'utf8' });
        expect(run.status, run.stderr).toBe(0);

        const specification = JSON.parse(fs.readFileSync(output, 'utf8'));
        const inventoryRows = fs.readFileSync(inventoryPath, 'utf8').split(/\r?\n/)
            .map((line) => line.split('|').map((cell) => cell.trim()))
            .filter((cells) => cells[1] === 'GET' && cells[2]?.replaceAll('`', '').startsWith('/api/'));
        expect(Object.keys(specification.paths).length).toBeGreaterThan(0);
        expect(Object.keys(specification.paths).length).toBeLessThanOrEqual(inventoryRows.length);
        expect(Object.values(specification.paths).every((item) => Object.keys(item).every((method) => method === 'get'))).toBe(true);
        expect(specification.paths['/api/trips/{id}'].get.parameters).toEqual([
            expect.objectContaining({ name: 'id', in: 'path', required: true }),
        ]);
        expect(run.stdout).toContain(`${Object.keys(specification.paths).length} GET paths`);
    });

    it('refuses a non-loopback target', () => {
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pns-zap-openapi-'));
        const output = path.join(tempDir, 'must-not-exist.json');
        const run = spawnSync(process.execPath, [scriptPath, output], {
            encoding: 'utf8',
            env: { ...process.env, ZAP_TARGET_URL: 'https://api.pickandsync.com' },
        });
        expect(run.status).toBe(2);
        expect(run.stderr).toContain('non-loopback target');
        expect(fs.existsSync(output)).toBe(false);
    });

    it('requires an output path', () => {
        const run = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8' });
        expect(run.status).toBe(2);
        expect(run.stderr).toContain('Usage:');
    });
});
