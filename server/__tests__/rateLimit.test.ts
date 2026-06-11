import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TokenBucket } from '../lib/rateLimit';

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
});
