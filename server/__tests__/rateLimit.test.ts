import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TokenBucket, RedisTokenBucket, createRateLimiter } from '../lib/rateLimit';
import { InMemoryStore, RedisStore } from '../services/redis';

describe('TokenBucket', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('allows up to capacity immediately, then rejects', () => {
        const bucket = new TokenBucket(5, 5 / 60); // 5 burst, 5/min refill
        for (let i = 0; i < 5; i++) expect(bucket.tryRemove('user-1')).toBe(true);
        expect(bucket.tryRemove('user-1')).toBe(false);
    });

    it('tracks keys independently', () => {
        const bucket = new TokenBucket(1, 1 / 60);
        expect(bucket.tryRemove('a')).toBe(true);
        expect(bucket.tryRemove('a')).toBe(false);
        expect(bucket.tryRemove('b')).toBe(true);
    });

    it('refills over time', () => {
        const bucket = new TokenBucket(1, 1 / 60); // 1 token per minute
        expect(bucket.tryRemove('a')).toBe(true);
        expect(bucket.tryRemove('a')).toBe(false);
        vi.advanceTimersByTime(61_000);
        expect(bucket.tryRemove('a')).toBe(true);
    });

    it('evicts idle buckets when the sweep threshold is reached', () => {
        const bucket = new TokenBucket(1, 1, 1_000, 2);
        expect(bucket.tryRemove('a')).toBe(true);
        expect(bucket.tryRemove('b')).toBe(true);
        vi.advanceTimersByTime(1_001);
        expect(bucket.tryRemove('c')).toBe(true);
        expect(bucket.size).toBe(1);
    });
});

describe('RedisTokenBucket', () => {
    // A Lua-free stand-in for the token-bucket script: the point of these tests is
    // the wiring and the degradation path, not Redis's own eval semantics.
    function fakeRedis() {
        const buckets = new Map<string, number>();
        return {
            evalCalls: [] as string[],
            async eval(_script: string, _n: number, key: string, capacity: string) {
                this.evalCalls.push(key);
                const tokens = buckets.get(key) ?? Number(capacity);
                if (tokens < 1) return 0;
                buckets.set(key, tokens - 1);
                return 1;
            },
        };
    }

    function redisStoreWith(client: unknown): RedisStore {
        const store = new RedisStore('redis://localhost:6379');
        vi.spyOn(store, 'client').mockReturnValue(client as never);
        return store;
    }

    it('allows up to capacity, then refuses', async () => {
        vi.useRealTimers();
        const bucket = new RedisTokenBucket(redisStoreWith(fakeRedis()), 'exec', 3, 1);
        expect(await bucket.take('user-1')).toBe(true);
        expect(await bucket.take('user-1')).toBe(true);
        expect(await bucket.take('user-1')).toBe(true);
        expect(await bucket.take('user-1')).toBe(false);
    });

    it('keeps separate buckets per key and namespaces them by scope', async () => {
        vi.useRealTimers();
        const redis = fakeRedis();
        const bucket = new RedisTokenBucket(redisStoreWith(redis), 'exec', 1, 1);
        expect(await bucket.take('user-1')).toBe(true);
        expect(await bucket.take('user-2')).toBe(true);
        expect(await bucket.take('user-1')).toBe(false);
        expect(redis.evalCalls[0]).toBe('ratelimit:exec:user-1');
    });

    it('degrades to per-process limiting instead of removing the limit when Redis is down', async () => {
        vi.stubEnv('DEV_MODE', 'true');
        vi.useRealTimers();
        const broken = { async eval() { throw new Error('ECONNREFUSED'); } };
        const bucket = new RedisTokenBucket(redisStoreWith(broken), 'exec', 2, 0);
        expect(await bucket.take('user-1')).toBe(true);
        expect(await bucket.take('user-1')).toBe(true);
        // Still enforced locally — a Redis outage must not become "unlimited".
        expect(await bucket.take('user-1')).toBe(false);
        vi.unstubAllEnvs();
    });

    it('fails closed in production during a Redis outage', async () => {
        vi.stubEnv('DEV_MODE', 'false');
        const bucket = new RedisTokenBucket(redisStoreWith({ async eval() { throw new Error('offline'); } }), 'exec', 2, 1);
        expect(await bucket.take('user')).toBe(false);
        vi.unstubAllEnvs();
    });
});

describe('createRateLimiter', () => {
    it('picks the in-process bucket without Redis and the shared one with it', () => {
        expect(createRateLimiter(new InMemoryStore(), 'exec', 5, 1)).toBeInstanceOf(TokenBucket);
        expect(createRateLimiter(new RedisStore('redis://localhost:6379'), 'exec', 5, 1)).toBeInstanceOf(RedisTokenBucket);
    });
});
