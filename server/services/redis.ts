// Storage layer: Store interface with self-hosted Redis (TCP) and in-memory
// implementations.
import IORedis from 'ioredis';
import { logger } from '../lib/logger';

export interface Store {
    connect(): Promise<void>;
    exists(key: string): Promise<number>;
    hSet(key: string, fieldOrObject: string | Record<string, string>, value?: string): Promise<number>;
    hGet(key: string, field: string): Promise<string | null>;
    hGetAll(key: string): Promise<Record<string, string>>;
    hDel(key: string, field: string): Promise<number>;
    hIncrBy(key: string, field: string, by: number): Promise<number>;
    hLen(key: string): Promise<number>;
    del(key: string): Promise<number>;
    sAdd(key: string, member: string): Promise<number>;
    sMembers(key: string): Promise<string[]>;
    sRem(key: string, member: string): Promise<number>;
    incr(key: string): Promise<number>;
    expire(key: string, seconds: number): Promise<number>;
}

export class InMemoryStore implements Store {
    private hashes: Map<string, Map<string, string>> = new Map();
    private sets: Map<string, Set<string>> = new Map();
    private strings: Map<string, string> = new Map();

    async connect(): Promise<void> {}

    async exists(key: string): Promise<number> {
        const hasHash = this.hashes.has(key);
        const hasString = this.strings.has(key);
        const hasSet = this.sets.has(key);
        return hasHash || hasString || hasSet ? 1 : 0;
    }

    async hSet(key: string, fieldOrObject: string | Record<string, string>, value?: string): Promise<number> {
        if (!this.hashes.has(key)) {
            this.hashes.set(key, new Map());
        }
        const hash = this.hashes.get(key)!;
        if (typeof fieldOrObject === 'object') {
            let count = 0;
            for (const [f, v] of Object.entries(fieldOrObject)) {
                if (!hash.has(f)) count++;
                hash.set(f, String(v));
            }
            return count;
        } else {
            const isNew = !hash.has(fieldOrObject);
            hash.set(fieldOrObject, String(value));
            return isNew ? 1 : 0;
        }
    }

    async hGet(key: string, field: string): Promise<string | null> {
        return this.hashes.get(key)?.get(field) ?? null;
    }

    async hGetAll(key: string): Promise<Record<string, string>> {
        const hash = this.hashes.get(key);
        if (!hash) return {};
        return Object.fromEntries(hash.entries());
    }

    async hDel(key: string, field: string): Promise<number> {
        const hash = this.hashes.get(key);
        if (!hash) return 0;
        return hash.delete(field) ? 1 : 0;
    }

    async hIncrBy(key: string, field: string, by: number): Promise<number> {
        if (!this.hashes.has(key)) {
            this.hashes.set(key, new Map());
        }
        const hash = this.hashes.get(key)!;
        const next = (Number(hash.get(field)) || 0) + by;
        hash.set(field, String(next));
        return next;
    }

    async hLen(key: string): Promise<number> {
        return this.hashes.get(key)?.size ?? 0;
    }

    async del(key: string): Promise<number> {
        let count = 0;
        if (this.hashes.delete(key)) count++;
        if (this.strings.delete(key)) count++;
        if (this.sets.delete(key)) count++;
        return count;
    }

    async sAdd(key: string, member: string): Promise<number> {
        if (!this.sets.has(key)) {
            this.sets.set(key, new Set());
        }
        const set = this.sets.get(key)!;
        const isNew = !set.has(member);
        set.add(member);
        return isNew ? 1 : 0;
    }

    async sMembers(key: string): Promise<string[]> {
        return Array.from(this.sets.get(key) ?? []);
    }

    async sRem(key: string, member: string): Promise<number> {
        const set = this.sets.get(key);
        if (!set) return 0;
        return set.delete(member) ? 1 : 0;
    }

    private expiries: Map<string, number> = new Map();

    // In-memory expiry is a timestamp check on access — good enough for dev.
    private evictIfExpired(key: string): void {
        const exp = this.expiries.get(key);
        if (exp !== undefined && Date.now() > exp) {
            this.strings.delete(key);
            this.expiries.delete(key);
        }
    }

    async incr(key: string): Promise<number> {
        this.evictIfExpired(key);
        const next = (Number(this.strings.get(key)) || 0) + 1;
        this.strings.set(key, String(next));
        return next;
    }

    async expire(key: string, seconds: number): Promise<number> {
        this.expiries.set(key, Date.now() + seconds * 1000);
        return 1;
    }
}

// Self-hosted Redis over a normal TCP connection (no per-request REST cap, and
// supports pub/sub — required for the Socket.IO adapter when running >1 instance).
export class RedisStore implements Store {
    private redis: IORedis;

    constructor(url: string) {
        this.redis = new IORedis(url, { lazyConnect: true, maxRetriesPerRequest: 3 });
    }

    async connect(): Promise<void> { await this.redis.connect(); await this.redis.ping(); }
    async close(): Promise<void> { await this.redis.quit(); }

    async exists(key: string): Promise<number> { return this.redis.exists(key); }

    async hSet(key: string, fieldOrObject: string | Record<string, string>, value?: string): Promise<number> {
        if (typeof fieldOrObject === 'object') return this.redis.hset(key, fieldOrObject);
        return this.redis.hset(key, fieldOrObject, value ?? '');
    }

    async hGet(key: string, field: string): Promise<string | null> { return this.redis.hget(key, field); }
    async hGetAll(key: string): Promise<Record<string, string>> { return this.redis.hgetall(key); }
    async hDel(key: string, field: string): Promise<number> { return this.redis.hdel(key, field); }
    async hIncrBy(key: string, field: string, by: number): Promise<number> { return this.redis.hincrby(key, field, by); }
    async hLen(key: string): Promise<number> { return this.redis.hlen(key); }
    async del(key: string): Promise<number> { return this.redis.del(key); }
    async sAdd(key: string, member: string): Promise<number> { return this.redis.sadd(key, member); }
    async sMembers(key: string): Promise<string[]> { return this.redis.smembers(key); }
    async sRem(key: string, member: string): Promise<number> { return this.redis.srem(key, member); }
    async incr(key: string): Promise<number> { return this.redis.incr(key); }
    async expire(key: string, seconds: number): Promise<number> { return this.redis.expire(key, seconds); }
}

export async function createStore(): Promise<Store> {
    // Prefer self-hosted TCP Redis when configured.
    if (process.env.REDIS_URL) {
        try {
            const store = new RedisStore(process.env.REDIS_URL);
            await store.connect();
            logger.info('Connected to Redis (TCP)');
            return store;
        } catch (err) {
            logger.error({ err }, 'Redis (TCP) connection failed — trying next store');
        }
    }
    const mem = new InMemoryStore();
    await mem.connect();
    logger.info('Using InMemoryStore (no Redis configured)');
    return mem;
}
