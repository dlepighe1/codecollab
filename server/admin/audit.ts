// Record of every admin action, kept about 13 months. One hash per month, so old
// entries expire on their own.
import { randomUUID } from 'node:crypto';
import type { Store } from '../services/redis';

export interface AuditEntry {
    at: number;
    adminId: string;
    action: 'plan.change' | 'room.end' | 'account.delete';
    target: string;
    detail?: string;
    outcome: 'started' | 'done' | 'failed';
}

const MONTHS = 13;
const keyFor = (date: Date) => `admin:audit:${date.toISOString().slice(0, 7)}`;

/** Written before the action runs, so an action that cannot be recorded does not happen. */
export async function audited(store: Store, entry: Pick<AuditEntry, 'adminId' | 'action' | 'target' | 'detail'>, task: () => Promise<void>): Promise<void> {
    const at = Date.now();
    const key = keyFor(new Date(at));
    const field = randomUUID();
    const write = (outcome: AuditEntry['outcome']) => store.hSet(key, field, JSON.stringify({ ...entry, at, outcome }));
    await write('started');
    await store.expire(key, MONTHS * 31 * 24 * 60 * 60);
    try { await task(); }
    catch (err) { await write('failed').catch(() => { /* stays "started" */ }); throw err; }
    await write('done');
}

export async function readAudit(store: Store, limit: number): Promise<AuditEntry[]> {
    const now = new Date();
    const keys = Array.from({ length: MONTHS }, (_, i) => keyFor(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));
    const months = await Promise.all(keys.map((key) => store.hGetAll(key)));
    return months.flatMap((month) => Object.values(month).map((raw) => JSON.parse(raw) as AuditEntry))
        .sort((a, b) => b.at - a.at).slice(0, limit);
}
