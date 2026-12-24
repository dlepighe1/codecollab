import { describe, expect, it, vi } from 'vitest';
import { cachedProbe } from '../lib/probe';

describe('readiness probe coalescing', () => {
    it('shares concurrent requests and caches unavailable results', async () => {
        let finish!: (value: { ok: boolean }) => void;
        const upstream = vi.fn(() => new Promise<{ ok: boolean }>(resolve => { finish = resolve; }));
        const probe = cachedProbe(upstream);
        const requests = Array.from({ length: 20 }, () => probe());
        expect(upstream).toHaveBeenCalledTimes(1);
        finish({ ok: false });
        await Promise.all(requests);
        expect(await probe()).toEqual({ ok: false });
        expect(upstream).toHaveBeenCalledTimes(1);
    });
});
