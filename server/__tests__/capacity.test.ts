import { describe, it, expect, beforeEach, beforeAll, afterAll } from 'vitest';
import { MemoryCapacityGate, RedisCapacityGate, createCapacityGate, type CapacityGate } from '../lib/capacity';
import { InMemoryStore, RedisStore } from '../services/redis';

// Same behaviour required of both implementations.
function contract(make: (max: number, now: () => number) => CapacityGate) {
    let time = 0;
    let gate: CapacityGate;
    beforeEach(() => { time = 1_000_000; gate = make(2, () => time); });
    const admitted = async (id: string) => (await gate.enter(id)).admitted;

    it('admits up to the limit, then queues in arrival order', async () => {
        expect(await admitted('a')).toBe(true);
        expect(await admitted('b')).toBe(true);
        expect(await gate.enter('c')).toEqual({ admitted: false, position: 1 });
        expect(await gate.enter('d')).toEqual({ admitted: false, position: 2 });
        expect(await gate.enter('c')).toEqual({ admitted: false, position: 1 });
        expect(await gate.snapshot()).toEqual({ active: 2, waiting: 2, max: 2 });
    });
    it('does not charge a second seat for another tab', async () => {
        await gate.enter('a'); await gate.enter('a');
        expect(await admitted('b')).toBe(true);
    });
    it('gives a freed seat to the head of the line, not whoever asks first', async () => {
        await gate.enter('a'); await gate.enter('b'); await gate.enter('c'); await gate.enter('d');
        await gate.release('a');
        time += 60_001;
        await gate.renew(['b']);
        expect(await admitted('d')).toBe(false);
        expect(await admitted('newcomer')).toBe(false);
        expect(await admitted('c')).toBe(true);
        expect((await gate.enter('d')).position).toBe(1);
    });
    it('keeps the seat through a short disconnect', async () => {
        await gate.enter('a'); await gate.enter('b');
        await gate.release('a');
        time += 30_000;
        expect(await admitted('c')).toBe(false);
        expect(await admitted('a')).toBe(true);
    });
    it('keeps heartbeating users seated and frees a crashed instance\'s seats', async () => {
        await gate.enter('a'); await gate.enter('b');
        time += 60_000; await gate.renew(['a']);
        time += 60_000;
        expect(await admitted('c')).toBe(true); // b expired
        expect(await admitted('d')).toBe(false);
    });
    it('drops people who stopped waiting', async () => {
        await gate.enter('a'); await gate.enter('b'); await gate.enter('gone');
        time += 80_000; await gate.renew(['a', 'b']); await gate.enter('c');
        time += 11_000;
        expect(await gate.enter('c')).toEqual({ admitted: false, position: 1 });
    });
    it('never oversells under a burst', async () => {
        const results = await Promise.all(Array.from({ length: 50 }, (_, i) => gate.enter(`u${i}`)));
        expect(results.filter((r) => r.admitted)).toHaveLength(2);
        expect(new Set(results.filter((r) => !r.admitted).map((r) => r.position)).size).toBe(48);
    });
}

describe('MemoryCapacityGate', () => contract((max, now) => new MemoryCapacityGate(max, { now })));

describe.skipIf(!process.env.REDIS_TEST_URL)('RedisCapacityGate (integration)', () => {
    // Its own database: redisStore.test.ts runs in parallel and flushes the shared one.
    const url = new URL(process.env.REDIS_TEST_URL!);
    url.pathname = '/11';
    const store = new RedisStore(url.href);
    beforeAll(() => store.connect());
    afterAll(() => store.close());
    beforeEach(async () => { await store.client().del('{capacity}:seats', '{capacity}:line', '{capacity}:waiting', '{capacity}:arrivals'); });
    contract((max, now) => new RedisCapacityGate(store, max, { now }));
});

describe('createCapacityGate', () => {
    it('is off unless a positive limit is configured', () => {
        expect(createCapacityGate(new InMemoryStore(), 0)).toBeNull();
        expect(createCapacityGate(new InMemoryStore(), Number.NaN)).toBeNull();
        expect(createCapacityGate(new InMemoryStore(), 5)).toBeInstanceOf(MemoryCapacityGate);
    });
});
