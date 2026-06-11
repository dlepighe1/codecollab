interface BucketState { tokens: number; last: number; }

export class TokenBucket {
    private buckets = new Map<string, BucketState>();

    constructor(private capacity: number, private refillPerSec: number) {}

    tryRemove(key: string): boolean {
        const now = Date.now();
        const b = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
        b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refillPerSec);
        b.last = now;
        const allowed = b.tokens >= 1;
        if (allowed) b.tokens -= 1;
        this.buckets.set(key, b);
        return allowed;
    }
}
