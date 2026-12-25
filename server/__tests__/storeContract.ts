import { it, expect, beforeEach } from 'vitest';
import type { Store } from '../services/redis';

// Behavioral contract every Store implementation must satisfy. `reset` is run
// before each test for implementations that share backing state (e.g. Redis).
export function runStoreContract(make: () => Store, reset?: () => Promise<void>) {
    beforeEach(async () => { if (reset) await reset(); });

    it('hSet/hGet/hGetAll round-trips strings', async () => {
        const s = make();
        await s.hSet('k', 'f', 'v');
        expect(await s.hGet('k', 'f')).toBe('v');
        await s.hSet('k', { a: '1', b: '2' });
        expect(await s.hGetAll('k')).toEqual({ f: 'v', a: '1', b: '2' });
    });

    it('hGet/hGetAll on missing keys return null/empty', async () => {
        const s = make();
        expect(await s.hGet('nope', 'f')).toBeNull();
        expect(await s.hGetAll('nope')).toEqual({});
    });

    it('exists/del/hLen/hDel behave like Redis', async () => {
        const s = make();
        expect(await s.exists('k')).toBe(0);
        await s.hSet('k', 'f', 'v');
        expect(await s.exists('k')).toBe(1);
        expect(await s.hLen('k')).toBe(1);
        expect(await s.hDel('k', 'f')).toBe(1);
        expect(await s.hDel('k', 'f')).toBe(0);
        await s.hSet('k', 'f', 'v');
        expect(await s.del('k')).toBeGreaterThan(0);
        expect(await s.exists('k')).toBe(0);
    });

    it('findKeys matches prefix and suffix literally, across key types', async () => {
        const s = make();
        await Promise.all(Array.from({ length: 600 }, (_, i) => s.hSet(`room:r${i}:config`, 'f', 'v')));
        await s.hSet('room:r1:users', 'f', 'v');
        await s.sAdd('user:a*:rooms', 'x');
        await s.sAdd('user:ab:rooms', 'x');
        expect(await s.findKeys('room:', ':config')).toHaveLength(600);
        expect(await s.findKeys('user:a*')).toEqual(['user:a*:rooms']);
        expect(await s.findKeys('nothing:')).toEqual([]);
    });

    it('hIncrBy creates the field at 0+by and accumulates across calls', async () => {
        const s = make();
        expect(await s.hIncrBy('h', 'n', 3)).toBe(3);
        expect(await s.hIncrBy('h', 'n', 2)).toBe(5);
        expect(await s.hGet('h', 'n')).toBe('5');
    });

    it('incr counts up from zero', async () => {
        const s = make();
        expect(await s.incr('counter')).toBe(1);
        expect(await s.incr('counter')).toBe(2);
    });

    it('expire is accepted', async () => {
        const s = make();
        await s.incr('counter');
        await expect(s.expire('counter', 60)).resolves.toBeDefined();
    });

    it('set operations work', async () => {
        const s = make();
        expect(await s.sAdd('set', 'm1')).toBe(1);
        expect(await s.sAdd('set', 'm1')).toBe(0);
        await s.sAdd('set', 'm2');
        expect((await s.sMembers('set')).sort()).toEqual(['m1', 'm2']);
        expect(await s.sRem('set', 'm1')).toBe(1);
    });
}
