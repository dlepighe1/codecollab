import { describe, it, expect } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { consumeDailyQuota, quotaKey } from '../lib/quota';

describe('consumeDailyQuota', () => {
    it('allows runs under the limit and rejects past it', async () => {
        const store = new InMemoryStore();
        for (let i = 0; i < 3; i++) {
            expect(await consumeDailyQuota(store, 'exec', 'u1', 3)).toBe(true);
        }
        expect(await consumeDailyQuota(store, 'exec', 'u1', 3)).toBe(false);
    });

    it('tracks users independently', async () => {
        const store = new InMemoryStore();
        expect(await consumeDailyQuota(store, 'exec', 'a', 1)).toBe(true);
        expect(await consumeDailyQuota(store, 'exec', 'a', 1)).toBe(false);
        expect(await consumeDailyQuota(store, 'exec', 'b', 1)).toBe(true);
    });

    it('tracks scopes independently', async () => {
        const store = new InMemoryStore();
        expect(await consumeDailyQuota(store, 'ai', 'a', 1)).toBe(true);
        expect(await consumeDailyQuota(store, 'ai', 'a', 1)).toBe(false);
        expect(await consumeDailyQuota(store, 'ai-complete', 'a', 1)).toBe(true);
    });

    it('keys include scope and the current UTC date', () => {
        expect(quotaKey('exec', 'u1')).toMatch(/^quota:exec:u1:\d{4}-\d{2}-\d{2}$/);
        expect(quotaKey('ai', 'u1')).toMatch(/^quota:ai:u1:\d{4}-\d{2}-\d{2}$/);
    });
});
