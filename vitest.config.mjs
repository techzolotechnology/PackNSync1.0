import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        exclude: [
            '**/node_modules/**',
            '**/dist/**',
            'Damage AI Inspection/**',
            'damage-ai-inspection/**',
            'apps/mobile/test/**',
            'cloudflare/share-links/test/**',
            'security-tests/validate-zap-target.test.mjs',
        ],
    },
});
