import type { Store } from '../services/redis';
import { logger } from './logger';

export const quotaKey = (userId: string): string =>
    `quota:exec:${userId}:${new Date().toISOString().slice(0, 10)}`;

// Returns true if the user still has quota; consumes one unit.
// Fails open: a store error must not take down code execution.
export async function consumeDailyQuota(store: Store, userId: string, limit: number): Promise<boolean> {
    try {
        const key = quotaKey(userId);
        const count = await store.incr(key);
        if (count === 1) await store.expire(key, 26 * 60 * 60); // outlive the UTC day
        return count <= limit;
    } catch (err) {
        logger.error({ err, userId }, 'quota check failed — allowing run');
        return true;
    }
}
