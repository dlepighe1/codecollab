import { describe, it, expect } from 'vitest';
import { InMemoryStore } from '../services/redis';
import type { Store } from '../services/redis';

describe('InMemoryStore', () => {
    const make = (): Store => new InMemoryStore();

    it('hSet/hGet/hGetAll round-trips strings', async () => {
        const s = make();
        await s.hSet('k', 'f', 'v');
        expect(await s.hGet('k', 'f')).toBe('v');
        await s.hSet('k', { a: '1', b: '2' });
        expect(await s.hGetAll('k')).toEqual({ f: 'v', a: '1', b: '2' });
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

    it('incr counts up from zero', async () => {
        const s = make();
        expect(await s.incr('counter')).toBe(1);
        expect(await s.incr('counter')).toBe(2);
    });

    it('expire is accepted (no-op semantics acceptable in memory)', async () => {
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
});
