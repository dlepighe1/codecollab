import type { Store } from '../services/redis';
import type { ProfileRepo } from '../services/profileRepo';

// A sampled metric: one UTC minute with foreground room activity counts once,
// even if the same person has several tabs or is routed to several servers.
export async function recordActiveMinute(store: Store, repo: ProfileRepo, userId: string, now = Date.now()) {
    const key = `activity:${userId}:${Math.floor(now / 60000)}`;
    const count = await store.incr(key);
    await store.expire(key, 120);
    if (count === 1) await repo.incrementUsage(userId, { activeMinutes: 1 });
}
