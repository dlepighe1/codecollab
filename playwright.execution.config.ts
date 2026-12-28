import { defineConfig } from '@playwright/test';
import config from './playwright.config';

// Real code execution: browser, server, Redis queue, worker and Piston.
// Kept apart from `npm run test:e2e` because it needs Piston running.
const redis = process.env.E2E_REDIS_URL;
if (!redis) throw new Error('Set E2E_REDIS_URL to a disposable Redis, for example redis://127.0.0.1:16379');
const backend = { DEV_MODE: 'true', EXECUTOR: 'piston', EXEC_WORKER: 'true', PROFILE_STORAGE: 'redis', REDIS_URL: redis,
    PISTON_API_URL: process.env.PISTON_API_URL || 'http://localhost:2000/api/v2' };

export default defineConfig({
    ...config,
    outputDir: './test-results/browser-execution',
    testIgnore: [],
    testMatch: 'execution.spec.ts',
    use: { ...config.use, baseURL: 'http://127.0.0.1:4175' },
    webServer: [
        { command: 'node --import tsx server/worker.ts', env: backend },
        // /ready answers 200 only once the worker and Piston are both up.
        { command: 'node --import tsx server/index.ts', url: 'http://127.0.0.1:3105/ready', reuseExistingServer: false,
            env: { ...backend, PORT: '3105', ALLOWED_ORIGINS: 'http://127.0.0.1:4175' } },
        { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4175 --strictPort', url: 'http://127.0.0.1:4175', reuseExistingServer: false,
            env: { VITE_DEV_MODE: 'true', VITE_ENABLE_WHITEBOARD: 'false', VITE_CLERK_PUBLISHABLE_KEY: '',
                VITE_SOCKET_URL: 'http://127.0.0.1:3105', VITE_HOCUSPOCUS_URL: 'ws://127.0.0.1:3105/collaboration' } },
    ],
});
