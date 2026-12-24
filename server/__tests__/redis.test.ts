import { describe, it, expect, vi } from 'vitest';
import { InMemoryStore, RedisStore } from '../services/redis';
import { runStoreContract } from './storeContract';

describe('InMemoryStore', () => {
    runStoreContract(() => new InMemoryStore());
    it('expires hashes and sets and starts fresh when their names are reused', async () => {
        vi.useFakeTimers();
        try {
            const store = new InMemoryStore();
            await store.hSet('hash', 'old', '1');
            await store.sAdd('set', 'old');
            await store.expire('hash', 1); await store.expire('set', 1);
            vi.advanceTimersByTime(1001);
            await store.hSet('hash', 'new', '2'); await store.sAdd('set', 'new');
            expect(await store.hGetAll('hash')).toEqual({ new: '2' });
            expect(await store.sMembers('set')).toEqual(['new']);
        } finally { vi.useRealTimers(); }
    });
});

describe('RedisStore failed-connect cleanup', () => {
    it('disconnect() after a failed connect stops background reconnection', async () => {
        // Dead port: connect() must reject, and disconnect() must put the client
        // in 'end' state — otherwise ioredis retries forever, spamming
        // "[ioredis] Unhandled error event: ECONNREFUSED" after the store has
        // already fallen back to in-memory (the bug this test pins).
        const store = new RedisStore('redis://127.0.0.1:6399');
        // Count error events on the underlying client: without disconnect(), the
        // default retryStrategy fires every 50ms–2s, so a 1.5s window would show
        // several. (Don't assert on client.status — ioredis leaves it at
        // 'reconnecting' cosmetically even after the retry loop is stopped.)
        const client = (store as unknown as { redis: import('ioredis').Redis }).redis;
        let errors = 0;
        client.on('error', () => { errors++; });
        await expect(store.connect()).rejects.toThrow();
        store.disconnect();
        const after = errors;
        await new Promise((r) => setTimeout(r, 1500));
        expect(errors).toBe(after); // no further connection attempts
    });
});
