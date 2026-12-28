import { defineConfig } from '@playwright/test';
import config from './playwright.config';

// Separate ports let browser correctness checks run beside the protocol harness.
export default defineConfig({
  ...config,
  outputDir: './test-results/browser-load',
  testMatch: ['whiteboard.spec.ts', 'workflows.spec.ts'],
  webServer: [
    { command: 'node --import tsx server/index.ts', url: 'http://127.0.0.1:3103/live', reuseExistingServer: false,
      env: { DEV_MODE: 'true', PORT: '3103', EXECUTOR: 'disabled', PROFILE_STORAGE: 'redis',
        REDIS_URL: process.env.E2E_REDIS_URL || '', ALLOWED_ORIGINS: 'http://127.0.0.1:4173' } },
    { command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4173', url: 'http://127.0.0.1:4173', reuseExistingServer: false,
      env: { VITE_DEV_MODE: 'true', VITE_ENABLE_WHITEBOARD: 'true', VITE_CLERK_PUBLISHABLE_KEY: '',
        VITE_SOCKET_URL: 'http://127.0.0.1:3103', VITE_HOCUSPOCUS_URL: 'ws://127.0.0.1:3103/collaboration' } },
  ],
});
