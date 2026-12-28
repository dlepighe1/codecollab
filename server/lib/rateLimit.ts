// Token-bucket rate limiting.
//
// Two implementations behind one async interface:
//   - TokenBucket:      per-process. Correct for one instance; with N instances a
//                       user gets N × the advertised limit, because each process
//                       keeps its own counters.
//   - RedisTokenBucket: shared across every instance (and across restarts) by
//                       keeping the bucket in Redis and refilling it inside a Lua
//                       script, so read-refill-consume is one atomic step.
//
// Both are consumed through `take()`. `tryRemove()` stays on the in-process bucket
// for callers (and tests) that need a synchronous answer.
import type { Store } from '../services/redis';
import { RedisStore } from '../services/redis';
import { logger } from './logger';

export interface RateLimiter {
    /** Consume one token. Resolves true when the caller may proceed. */
    take(key: string): Promise<boolean>;
}

interface BucketState { tokens: number; last: number; }

export class TokenBucket implements RateLimiter {
    private buckets = new Map<string, BucketState>();

    constructor(
        private capacity: number,
        private refillPerSec: number,
        private maxIdleMs = 15 * 60 * 1000,
        private sweepThreshold = 1_000,
    ) {}

    private sweep(now: number): void {
        if (this.buckets.size < this.sweepThreshold) return;
        for (const [key, state] of this.buckets) {
            if (now - state.last > this.maxIdleMs) this.buckets.delete(key);
        }
    }

    tryRemove(key: string): boolean {
        const now = Date.now();
        this.sweep(now);
        const b = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
        b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refillPerSec);
        b.last = now;
        const allowed = b.tokens >= 1;
        if (allowed) b.tokens -= 1;
        this.buckets.set(key, b);
        return allowed;
    }

    async take(key: string): Promise<boolean> { return this.tryRemove(key); }

    get size(): number { return this.buckets.size; }
}

// Refill and consume in one round trip so two instances can never both see the
// last token. Redis time is not used: the caller's clock only moves the refill
// forward, and a skewed clock costs at most a few tokens either way.
const TAKE_SCRIPT = `
local state = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local capacity = tonumber(ARGV[1])
local refill = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local tokens = tonumber(state[1])
local ts = tonumber(state[2])
if tokens == nil or ts == nil then
  tokens = capacity
  ts = now
end
tokens = math.min(capacity, tokens + ((now - ts) / 1000) * refill)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[4]))
return allowed`;

export class RedisTokenBucket implements RateLimiter {
    // Used only when Redis is unreachable, so an outage degrades to per-process
    // limiting rather than removing the limit entirely.
    private readonly fallback: TokenBucket;

    constructor(
        private readonly store: RedisStore,
        private readonly scope: string,
        private readonly capacity: number,
        private readonly refillPerSec: number,
    ) {
        this.fallback = new TokenBucket(capacity, refillPerSec);
    }

    async take(key: string): Promise<boolean> {
        // Idle buckets are worthless once fully refilled; expire them then.
        const ttlMs = Math.ceil((this.capacity / this.refillPerSec) * 1000) + 60_000;
        try {
            const allowed = await this.store.client().eval(
                TAKE_SCRIPT, 1, `ratelimit:${this.scope}:${key}`,
                String(this.capacity), String(this.refillPerSec), String(Date.now()), String(ttlMs),
            );
            return allowed === 1;
        } catch (err) {
            if (process.env.DEV_MODE !== 'true') {
                logger.error({ err, scope: this.scope }, 'shared rate limiter unavailable; rejecting request');
                return false;
            }
            logger.error({ err, scope: this.scope }, 'redis rate limiter unavailable — degrading to per-process limiting');
            return this.fallback.take(key);
        }
    }
}

export function createRateLimiter(store: Store, scope: string, capacity: number, refillPerSec: number): RateLimiter {
    if (store instanceof RedisStore) return new RedisTokenBucket(store, scope, capacity, refillPerSec);
    return new TokenBucket(capacity, refillPerSec);
}
