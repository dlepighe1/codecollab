import { describe, it, expect, vi } from 'vitest';
import { LocalLock, RedisLock, createLock, waitForLocks } from '../lib/locks';
import { InMemoryStore, RedisStore } from '../services/redis';

// Minimal stand-in for the ioredis surface the lock uses. `set` honours NX/PX the
// way Redis does so the contention tests are meaningful.
function fakeRedis() {
    const keys = new Map<string, { value: string; expiresAt: number }>();
    const calls = { set: 0, eval: 0 };
    return {
        keys,
        calls,
        async set(key: string, value: string, _px: string, ttlMs: number, _nx: string) {
            calls.set += 1;
            const existing = keys.get(key);
            if (existing && existing.expiresAt > Date.now()) return null;
            keys.set(key, { value, expiresAt: Date.now() + ttlMs });
            return 'OK';
        },
        async eval(_script: string, _numKeys: number, key: string, token: string) {
            calls.eval += 1;
            const existing = keys.get(key);
            if (existing && existing.value === token) { keys.delete(key); return 1; }
            return 0;
        },
    };
}

function storeWith(client: unknown): RedisStore {
    const store = new RedisStore('redis://localhost:6379');
    vi.spyOn(store, 'client').mockReturnValue(client as never);
    return store;
}

describe('RedisLock', () => {
    it('serializes two holders of the same key', async () => {
        const lock = new RedisLock(storeWith(fakeRedis()), { retryDelayMs: 1 });
        const events: string[] = [];

        const first = lock.runExclusive('room-a', async () => {
            events.push('first-start');
            await new Promise((r) => setTimeout(r, 20));
            events.push('first-end');
        });
        // Give the first call time to actually take the lock before racing it.
        await new Promise((r) => setTimeout(r, 5));
        const second = lock.runExclusive('room-a', async () => { events.push('second'); });

        await Promise.all([first, second]);
        expect(events).toEqual(['first-start', 'first-end', 'second']);
    });

    it('does not serialize different keys', async () => {
        const lock = new RedisLock(storeWith(fakeRedis()), { retryDelayMs: 1 });
        const events: string[] = [];
        await Promise.all([
            lock.runExclusive('room-a', async () => {
                events.push('a-start');
                await new Promise((r) => setTimeout(r, 20));
                events.push('a-end');
            }),
            (async () => {
                await new Promise((r) => setTimeout(r, 5));
                await lock.runExclusive('room-b', async () => { events.push('b'); });
            })(),
        ]);
        expect(events).toEqual(['a-start', 'b', 'a-end']);
    });

    it('releases the lock even when the task throws', async () => {
        const redis = fakeRedis();
        const lock = new RedisLock(storeWith(redis), { retryDelayMs: 1 });
        await expect(lock.runExclusive('room-a', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
        expect(redis.keys.has('lock:room-a')).toBe(false);
        // A later holder can take it straight away.
        await expect(lock.runExclusive('room-a', async () => 'ok')).resolves.toBe('ok');
    });

    it('only deletes a lock it still owns, so it cannot free someone else\'s', async () => {
        const redis = fakeRedis();
        const lock = new RedisLock(storeWith(redis), { retryDelayMs: 1 });
        await lock.runExclusive('room-a', async () => {
            // Simulate the TTL lapsing and another instance taking over mid-task.
            redis.keys.set('lock:room-a', { value: 'another-instance', expiresAt: Date.now() + 10_000 });
        });
        expect(redis.keys.get('lock:room-a')?.value).toBe('another-instance');
    });

    it('gives up rather than hanging when the lock never frees', async () => {
        const redis = fakeRedis();
        redis.keys.set('lock:room-a', { value: 'held-elsewhere', expiresAt: Date.now() + 60_000 });
        const lock = new RedisLock(storeWith(redis), { retryDelayMs: 1, acquireTimeoutMs: 30 });
        await expect(lock.runExclusive('room-a', async () => 'never')).rejects.toThrow(/could not acquire lock/);
    });

    it('rejects mutations when distributed coordination is unavailable', async () => {
        const broken = { async set() { throw new Error('ECONNREFUSED'); }, async eval() { return 0; } };
        const lock = new RedisLock(storeWith(broken));
        const task = vi.fn();
        await expect(lock.runExclusive('room-a', task)).rejects.toThrow('coordination unavailable');
        expect(task).not.toHaveBeenCalled();
    });

});

describe('createLock', () => {
    it('uses the process-local lock when the store is not Redis', () => {
        expect(createLock(new InMemoryStore())).toBeInstanceOf(LocalLock);
    });

    it('uses the Redis lock when the store is Redis', () => {
        expect(createLock(new RedisStore('redis://localhost:6379'))).toBeInstanceOf(RedisLock);
    });
});

describe('waitForLocks', () => {
    it('holds shutdown until the running task has released its lock', async () => {
        const redis = fakeRedis();
        const lock = new RedisLock(storeWith(redis));
        let finish = () => {};
        const task = lock.runExclusive('room-a', () => new Promise<void>((r) => { finish = r; }));
        await vi.waitFor(() => expect(redis.keys.has('lock:room-a')).toBe(true));

        let drained = false;
        const waiting = waitForLocks(1_000).then((ok) => { drained = true; return ok; });
        await new Promise((r) => setTimeout(r, 20));
        expect(drained).toBe(false);

        finish();
        expect(await waiting).toBe(true);
        expect(redis.keys.size).toBe(0);
        await task;
    });

    it('gives up on a stuck task, and forgets one that failed', async () => {
        const lock = new RedisLock(storeWith(fakeRedis()));
        let fail = (_: Error) => {};
        const task = lock.runExclusive('room-a', () => new Promise<void>((_, reject) => { fail = reject; }));
        expect(await waitForLocks(20)).toBe(false);
        await vi.waitFor(() => { fail(new Error('boom')); });
        await expect(task).rejects.toThrow('boom');
        expect(await waitForLocks(20)).toBe(true);
    });
});
