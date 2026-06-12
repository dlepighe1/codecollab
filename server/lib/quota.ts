import type { Store } from '../services/redis';
import { logger } from './logger';

export const quotaKey = (scope: string, userId: string): string =>
    `quota:${scope}:${userId}:${new Date().toISOString().slice(0, 10)}`;

// Returns true if the user still has quota in this scope; consumes one unit.
// Fails open: a store error must not take down the feature.
export async function consumeDailyQuota(store: Store, scope: string, userId: string, limit: number): Promise<boolean> {
    try {
        const key = quotaKey(scope, userId);
        const count = await store.incr(key);
        if (count === 1) await store.expire(key, 26 * 60 * 60); // outlive the UTC day
        return count <= limit;
    } catch (err) {
        logger.error({ err, userId }, 'quota check failed — allowing run');
        return true;
    }
}
