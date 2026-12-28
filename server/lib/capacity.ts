// Server-wide admission control: a fixed number of seats and a first-come line.
//
// Someone with a seat always keeps it, including through a short disconnect. New
// arrivals beyond the limit wait in order and are admitted as seats free up. With
// Redis the seats are shared, so the limit covers every backend instance together.
import type { Store } from '../services/redis';
import { RedisStore } from '../services/redis';

export interface Admission { admitted: boolean; position: number; }
export interface CapacitySnapshot { active: number; waiting: number; max: number; }

export interface CapacityGate {
    /** Take (or keep) a seat, or join/keep a place in line. position is 1-based. */
    enter(userId: string): Promise<Admission>;
    /** Heartbeat for users connected to this instance. */
    renew(userIds: string[]): Promise<void>;
    /** Last connection closed: hold the seat briefly so a reconnect gets it back. */
    release(userId: string): Promise<void>;
    snapshot(): Promise<CapacitySnapshot>;
}

export interface CapacityOptions {
    seatMs?: number;   // seat lifetime without a heartbeat (covers a crashed instance)
    graceMs?: number;  // seat lifetime after a clean disconnect
    waitMs?: number;   // place in line without a retry; background tabs may only wake once a minute
    now?: () => number;
}
const withDefaults = (o: CapacityOptions) => ({
    seatMs: o.seatMs ?? 90_000, graceMs: o.graceMs ?? 60_000, waitMs: o.waitMs ?? 90_000, now: o.now ?? Date.now,
});

export class MemoryCapacityGate implements CapacityGate {
    private readonly seats = new Map<string, number>(); // user -> expiry
    private readonly line = new Map<string, number>();  // insertion order is the line order
    private readonly o: ReturnType<typeof withDefaults>;
    constructor(private readonly max: number, options: CapacityOptions = {}) { this.o = withDefaults(options); }

    private purge(now: number) {
        for (const map of [this.seats, this.line]) for (const [id, expiry] of map) if (expiry <= now) map.delete(id);
    }

    async enter(userId: string): Promise<Admission> {
        const now = this.o.now();
        this.purge(now);
        if (!this.seats.has(userId)) {
            this.line.set(userId, now + this.o.waitMs); // keeps the original position when already present
            const rank = [...this.line.keys()].indexOf(userId);
            if (rank >= this.max - this.seats.size) return { admitted: false, position: rank + 1 };
        }
        this.line.delete(userId);
        this.seats.set(userId, now + this.o.seatMs);
        return { admitted: true, position: 0 };
    }

    async renew(userIds: string[]) { for (const id of userIds) this.seats.set(id, this.o.now() + this.o.seatMs); }
    async release(userId: string) { if (this.seats.has(userId)) this.seats.set(userId, this.o.now() + this.o.graceMs); }
    async snapshot() { this.purge(this.o.now()); return { active: this.seats.size, waiting: this.line.size, max: this.max }; }
}

// The shared {capacity} tag keeps every key on one node if Redis is ever clustered.
const SEATS = '{capacity}:seats';     // user -> expiry
const LINE = '{capacity}:line';       // user -> arrival number
const WAITING = '{capacity}:waiting'; // user -> expiry of their place in line
const ARRIVALS = '{capacity}:arrivals';

const PURGE = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
for _, id in ipairs(redis.call('ZRANGEBYSCORE', KEYS[3], '-inf', ARGV[1])) do
  redis.call('ZREM', KEYS[2], id)
  redis.call('ZREM', KEYS[3], id)
end`;

// One script, so two instances can never hand out the same last seat.
const ENTER = `${PURGE}
local user, now = ARGV[2], tonumber(ARGV[1])
if not redis.call('ZSCORE', KEYS[1], user) then
  if not redis.call('ZSCORE', KEYS[2], user) then
    redis.call('ZADD', KEYS[2], redis.call('INCR', KEYS[4]), user)
  end
  redis.call('ZADD', KEYS[3], now + tonumber(ARGV[5]), user)
  local rank = redis.call('ZRANK', KEYS[2], user)
  if rank >= tonumber(ARGV[3]) - redis.call('ZCARD', KEYS[1]) then return rank + 1 end
end
redis.call('ZREM', KEYS[2], user)
redis.call('ZREM', KEYS[3], user)
redis.call('ZADD', KEYS[1], now + tonumber(ARGV[4]), user)
return 0`;

const SNAPSHOT = `${PURGE}
return {redis.call('ZCARD', KEYS[1]), redis.call('ZCARD', KEYS[2])}`;

export class RedisCapacityGate implements CapacityGate {
    private readonly o: ReturnType<typeof withDefaults>;
    constructor(private readonly store: RedisStore, private readonly max: number, options: CapacityOptions = {}) { this.o = withDefaults(options); }

    async enter(userId: string): Promise<Admission> {
        const position = Number(await this.store.client().eval(ENTER, 4, SEATS, LINE, WAITING, ARRIVALS,
            this.o.now(), userId, this.max, this.o.seatMs, this.o.waitMs));
        return { admitted: position === 0, position };
    }
    async renew(userIds: string[]) {
        if (userIds.length === 0) return;
        const expiry = this.o.now() + this.o.seatMs;
        await this.store.client().zadd(SEATS, ...userIds.flatMap((id) => [expiry, id]));
    }
    // A user with another tab on a different instance gets the full seat back on that
    // instance's next heartbeat, well inside the grace period.
    async release(userId: string) { await this.store.client().zadd(SEATS, 'XX', this.o.now() + this.o.graceMs, userId); }
    async snapshot() {
        const [active, waiting] = await this.store.client().eval(SNAPSHOT, 3, SEATS, LINE, WAITING, this.o.now()) as number[];
        return { active, waiting, max: this.max };
    }
}

/** null when MAX_ACTIVE_USERS is unset or 0: no limit. */
export function createCapacityGate(store: Store, max = Number(process.env.MAX_ACTIVE_USERS || 0)): CapacityGate | null {
    if (!(max > 0)) return null;
    return store instanceof RedisStore ? new RedisCapacityGate(store, max) : new MemoryCapacityGate(max);
}
