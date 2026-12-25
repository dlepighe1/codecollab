import { describe, it, expect, afterEach, vi } from 'vitest';
import { validateDeployment } from '../../scripts/deployment-config.mjs';
import { createExecutor, DisabledExecutor } from '../services/executor';

const configuration = {
    DEV_MODE: 'false', VITE_DEV_MODE: 'false', CLERK_SECRET_KEY: 'secret-test-only',
    VITE_CLERK_PUBLISHABLE_KEY: 'public-test-only', REDIS_URL: 'redis://private-redis:6379',
    ALLOWED_ORIGINS: 'https://showcase.example.org,https://second.example.org',
    VITE_SOCKET_URL: 'https://api.example.org', VITE_ENABLE_WHITEBOARD: 'false',
    EXECUTOR: 'disabled', DEPLOYMENT_MODE: 'showcase', PROFILE_STORAGE: 'redis',
};
afterEach(() => vi.unstubAllEnvs());
describe('deployment configuration', () => {
    it('accepts an authenticated durable showcase without optional providers', () => {
        expect(validateDeployment(configuration)).toEqual([]);
    });
    it.each(['http://app.example.org', 'https://app.example.org/path', 'https://*.example.org', 'https://user:pass@app.example.org', 'https://localhost'])('rejects unsafe origin %s', origin => {
        expect(validateDeployment({ ...configuration, ALLOWED_ORIGINS: origin }, 'server').length).toBeGreaterThan(0);
    });
    it('rejects disabled execution for a full launch and development escape hatches', () => {
        const errors = validateDeployment({ ...configuration, DEPLOYMENT_MODE: 'full', DEV_MODE: 'true', ALLOW_IN_MEMORY_STORE: 'true' });
        expect(errors).toContain('Disabled execution requires DEPLOYMENT_MODE=showcase');
        expect(errors).toContain('DEV_MODE must be false');
        expect(errors).toContain('ALLOW_IN_MEMORY_STORE must not be true');
        expect(errors.join(' ')).not.toContain(configuration.CLERK_SECRET_KEY);
    });
    it('validates frontend and backend environments independently', () => {
        expect(validateDeployment({ VITE_DEV_MODE: 'false', VITE_CLERK_PUBLISHABLE_KEY: 'pk-test', VITE_SOCKET_URL: 'https://api.example.org', VITE_ENABLE_WHITEBOARD: 'false' }, 'client')).toEqual([]);
        expect(validateDeployment({ ...configuration, VITE_ENABLE_WHITEBOARD: 'true' }, 'client')).toContain('VITE_TLDRAW_LICENSE_KEY is required');
    });
    it('asks the admin site only for what it uses', () => {
        const admin = { VITE_DEV_MODE: 'false', VITE_CLERK_PUBLISHABLE_KEY: 'pk-test', VITE_SOCKET_URL: 'https://api.example.org' };
        expect(validateDeployment(admin, 'admin')).toEqual([]);
        expect(validateDeployment({ ...admin, VITE_DEV_MODE: 'true' }, 'admin')).toEqual(['VITE_DEV_MODE must be false']);
    });
    it('does not execute or simulate code in disabled mode', async () => {
        vi.stubEnv('EXECUTOR', 'disabled'); vi.stubEnv('DEV_MODE', 'false'); vi.stubEnv('DEPLOYMENT_MODE', 'showcase');
        const executor = createExecutor();
        expect(executor).toBeInstanceOf(DisabledExecutor);
        expect((await executor.health!()).ok).toBe(true);
        await expect(executor.execute({ language: 'javascript', code: 'console.log(1)' })).rejects.toThrow(/disabled/);
    });
});
