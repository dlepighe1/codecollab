import { describe, it, expect } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { consumeDailyQuota, quotaKey } from '../lib/quota';

describe('consumeDailyQuota', () => {
    it('allows runs under the limit and rejects past it', async () => {
        const store = new InMemoryStore();
        for (let i = 0; i < 3; i++) {
            expect(await consumeDailyQuota(store, 'u1', 3)).toBe(true);
        }
        expect(await consumeDailyQuota(store, 'u1', 3)).toBe(false);
    });

    it('tracks users independently', async () => {
        const store = new InMemoryStore();
        expect(await consumeDailyQuota(store, 'a', 1)).toBe(true);
        expect(await consumeDailyQuota(store, 'a', 1)).toBe(false);
        expect(await consumeDailyQuota(store, 'b', 1)).toBe(true);
    });

    it('keys include the current UTC date', () => {
        expect(quotaKey('u1')).toMatch(/^quota:exec:u1:\d{4}-\d{2}-\d{2}$/);
    });
});
