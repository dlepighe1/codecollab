import type { Store } from '../services/redis';
import { logger } from './logger';

export const quotaKey = (scope: string, userId: string): string =>
    `quota:${scope}:${userId}:${new Date().toISOString().slice(0, 10)}`;

// Returns true if the user still has quota in this scope; consumes one unit.
// Development may fail open for convenience. Production denies on a store
// failure by default so an outage cannot silently disable usage controls.
export async function consumeDailyQuota(store: Store, scope: string, userId: string, limit: number): Promise<boolean> {
    try {
        const key = quotaKey(scope, userId);
        const count = await store.incr(key);
        if (count === 1) await store.expire(key, 26 * 60 * 60); // outlive the UTC day
        return count <= limit;
    } catch (err) {
        const failOpen = process.env.QUOTA_FAIL_OPEN === 'true' || process.env.DEV_MODE === 'true';
        logger.error({ err, userId, failOpen }, 'quota check failed');
        return failOpen;
    }
}
