// Mutual exclusion for critical sections that must hold across EVERY backend
// instance, not just this process.
//
// The in-process KeyedMutex (lib/mutex.ts) is correct for one node and worthless
// for two: run a second instance and two joiners racing the same room can both
// read `memberCount = 3`, both pass the capacity check, and both be admitted.
// Same shape of bug for slot/colour assignment and for first-writer room creation.
//
// RedisLock is the multi-instance implementation: SET NX PX to acquire, a
// compare-and-delete Lua script to release (so a lock that expired mid-task and
// was re-acquired by someone else is never deleted by the original holder).
// LocalLock keeps the old behaviour for dev/in-memory runs.
import type { Store } from '../services/redis';
import { RedisStore } from '../services/redis';
import { KeyedMutex } from './mutex';
import { logger } from './logger';

export interface Lock {
    /** Run `task` while holding `key`. Throws if the lock cannot be acquired in time. */
    runExclusive<T>(key: string, task: () => Promise<T>): Promise<T>;
}

export class LocalLock implements Lock {
    private readonly mutex = new KeyedMutex();
    runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
        return this.mutex.runExclusive(key, task);
    }
}

// Every Redis-locked task in this process, from first attempt to release.
const running = new Set<Promise<unknown>>();

/**
 * Wait for locked tasks to finish, for shutdown to call before it closes Redis. A lock
 * whose holder loses Redis cannot be released and blocks its room until the TTL lapses,
 * which is longer than a rejoining user waits. Returns false if time ran out.
 */
export async function waitForLocks(timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (running.size > 0) {
        const left = deadline - Date.now();
        if (left <= 0) return false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
            Promise.allSettled([...running]),
            new Promise((resolve) => { timer = setTimeout(resolve, left); }),
        ]);
        clearTimeout(timer);
    }
    return true;
}

// Release only if we still own it: DEL on a lock whose TTL already lapsed would
// free a lock a *different* instance is currently holding.
const RELEASE_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0`;

export interface RedisLockOptions {
    /** How long the lock survives if the holder dies mid-task. */
    ttlMs?: number;
    /** How long to keep retrying before giving up. */
    acquireTimeoutMs?: number;
    /** Base retry delay; jittered to avoid a thundering herd on a hot room. */
    retryDelayMs?: number;
}

export class RedisLock implements Lock {
    private readonly ttlMs: number;
    private readonly acquireTimeoutMs: number;
    private readonly retryDelayMs: number;

    constructor(private readonly store: RedisStore, options: RedisLockOptions = {}) {
        this.ttlMs = options.ttlMs ?? 10_000;
        this.acquireTimeoutMs = options.acquireTimeoutMs ?? 5_000;
        this.retryDelayMs = options.retryDelayMs ?? 25;
    }

    async runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
        const work = this.runLocked(key, task);
        running.add(work);
        try { return await work; }
        finally { running.delete(work); }
    }

    private async runLocked<T>(key: string, task: () => Promise<T>): Promise<T> {
        const redisKey = `lock:${key}`;
        const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const deadline = Date.now() + this.acquireTimeoutMs;
        const client = this.store.client();

        let acquired = false;
        while (Date.now() < deadline) {
            try {
                if (await client.set(redisKey, token, 'PX', this.ttlMs, 'NX')) { acquired = true; break; }
            } catch (err) {
                logger.error({ err, key }, 'redis lock unavailable; rejecting mutation');
                throw new Error('Room coordination unavailable. Please retry.');
            }
            const jitter = this.retryDelayMs * (0.5 + Math.random());
            await new Promise((r) => setTimeout(r, jitter));
        }
        if (!acquired) throw new Error(`could not acquire lock ${key} within ${this.acquireTimeoutMs}ms`);

        try {
            return await task();
        } finally {
            try { await client.eval(RELEASE_SCRIPT, 1, redisKey, token); }
            catch (err) { logger.warn({ err, key }, 'lock release failed; it will expire on its own'); }
        }
    }
}

export function createLock(store: Store, options?: RedisLockOptions): Lock {
    if (store instanceof RedisStore) return new RedisLock(store, options);
    return new LocalLock();
}
