import { defineConfig } from '@playwright/test';

export default defineConfig({
    expect: { timeout: 15000 },
    testIgnore: 'execution.spec.ts', // needs Piston: playwright.execution.config.ts
    testDir: './e2e', timeout: 60000, workers: 1, fullyParallel: false,
    use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium',
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
        trace: 'retain-on-failure', screenshot: 'only-on-failure' },
    webServer: [
        { command: 'node --import tsx server/index.ts', url: 'http://127.0.0.1:3101/live', reuseExistingServer: false,
            env: { DEV_MODE: 'true', PORT: '3101', EXECUTOR: process.env.E2E_SHOWCASE ? 'disabled' : 'mock', DEPLOYMENT_MODE: process.env.E2E_SHOWCASE ? 'showcase' : 'full', REDIS_URL: process.env.E2E_REDIS_URL || '', ALLOWED_ORIGINS: 'http://127.0.0.1:4173' } },
        { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173', reuseExistingServer: false,
            env: { VITE_DEV_MODE: 'true', VITE_ENABLE_WHITEBOARD: process.env.E2E_SHOWCASE ? 'false' : 'true', VITE_CLERK_PUBLISHABLE_KEY: '', VITE_SOCKET_URL: 'http://127.0.0.1:3101', VITE_HOCUSPOCUS_URL: 'ws://127.0.0.1:3101/collaboration' } },
    ],
});
