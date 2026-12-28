import { describe, it, expect, vi } from 'vitest';
import IORedis from 'ioredis';
import {
    RedisExecQueue, JOBS_KEY, PROCESSING_KEY, DEAD_KEY, STALE_JOB_MS, MAX_JOB_ATTEMPTS,
    resultKey, RESULTS_CHANNEL,
    type QueuePublisher, type QueueSubscriber, type ExecJob,
} from '../services/execQueue';
import { reapStaleJobs } from '../worker';
import type { ExecResult } from '../services/executor';

const okResult: ExecResult = { stdout: 'ok\n', stderr: '', exitCode: 0 };

// Publisher/subscriber fakes with a parked-result store, so a test can simulate a
// worker that ran the job and published a result nobody was listening for.
function fakes() {
    const parked = new Map<string, string>();
    let listener: ((channel: string, message: string) => void) | undefined;
    const pub: QueuePublisher & { pushed: string[]; parked: Map<string, string> } = {
        pushed: [],
        parked,
        lpush: vi.fn(async (_key: string, value: string) => { pub.pushed.push(value); return 1; }),
        lpop: vi.fn(async (key: string) => {
            const value = parked.get(key) ?? null;
            parked.delete(key);
            return value;
        }),
        quit: vi.fn(async () => 'OK'),
    };
    const sub: QueueSubscriber & { emit: (msg: string) => void } = {
        subscribe: vi.fn(async () => 1),
        on: (_event, l) => { listener = l; },
        quit: vi.fn(async () => 'OK'),
        emit: (msg: string) => listener?.(RESULTS_CHANNEL, msg),
    };
    return { pub, sub };
}

describe('RedisExecQueue result recovery', () => {
    // Pub/sub has no delivery guarantee. If the server's subscriber connection is
    // reconnecting at the instant the worker publishes, that result is gone and the
    // user sits through the full 45s timeout for a run that actually succeeded.
    it('recovers a result whose PUBLISH was missed, instead of reporting executor-down', async () => {
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub, 20);
        const pending = queue.submit({ language: 'python', code: 'print(1)' });
        const job: ExecJob = JSON.parse(pub.pushed.at(-1)!);
        // The worker parked its result but the publish never reached us.
        pub.parked.set(resultKey(job.jobId), JSON.stringify({ jobId: job.jobId, result: okResult }));

        await expect(pending).resolves.toEqual(okResult);
    });

    it('still reports a timeout when nothing ran at all', async () => {
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub, 20);
        await expect(queue.submit({ language: 'python', code: 'print(1)' })).rejects.toThrow(/timeout/);
    });

    it('stamps jobs so a stalled one can be detected', async () => {
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub, 20);
        void queue.submit({ language: 'python', code: 'print(1)' }).catch(() => { /* times out */ });
        const job: ExecJob = JSON.parse(pub.pushed.at(-1)!);
        expect(job.enqueuedAt).toBeGreaterThan(0);
        expect(job.attempts).toBe(0);
    });
});

// ioredis stand-in covering only the list/lock commands the reaper drives.
function fakeRedis(processing: string[] = [], lockHeld = false) {
    const lists = new Map<string, string[]>([[PROCESSING_KEY, [...processing]]]);
    const listOf = (key: string) => {
        if (!lists.has(key)) lists.set(key, []);
        return lists.get(key)!;
    };
    return {
        lists,
        async set() { return lockHeld ? null : 'OK'; },
        async lrange(key: string) { return [...listOf(key)]; },
        async lrem(key: string, _count: number, value: string) {
            const list = listOf(key);
            const index = list.indexOf(value);
            if (index === -1) return 0;
            list.splice(index, 1);
            return 1;
        },
        async lpush(key: string, value: string) { listOf(key).unshift(value); return listOf(key).length; },
        async ltrim() { return 'OK'; },
    } as unknown as IORedis & { lists: Map<string, string[]> };
}

const jobJson = (over: Partial<ExecJob> = {}) =>
    JSON.stringify({ jobId: 'j1', language: 'python', code: 'print(1)', enqueuedAt: 0, attempts: 0, ...over });

describe('reapStaleJobs', () => {
    const now = 10 * STALE_JOB_MS;

    // A plain BRPOP deletes the job the moment a worker takes it, so a worker that
    // dies mid-run takes the job with it and the user just waits out the timeout.
    it('requeues a job abandoned by a dead worker', async () => {
        const redis = fakeRedis([jobJson({ enqueuedAt: now - STALE_JOB_MS - 1 })]);
        expect(await reapStaleJobs(redis, now)).toEqual({ requeued: 1, dead: 0 });
        expect(redis.lists.get(PROCESSING_KEY)).toEqual([]);
        const requeued: ExecJob = JSON.parse(redis.lists.get(JOBS_KEY)![0]);
        expect(requeued.jobId).toBe('j1');
        expect(requeued.attempts).toBe(1);
        expect(requeued.enqueuedAt).toBe(now);
    });

    // The executors allow 35s per run, so a job in flight for 30s is working, not dead.
    it('leaves a job that is still within its run window alone', async () => {
        const redis = fakeRedis([jobJson({ enqueuedAt: now - 1_000 })]);
        expect(await reapStaleJobs(redis, now)).toEqual({ requeued: 0, dead: 0 });
        expect(redis.lists.get(PROCESSING_KEY)).toHaveLength(1);
        expect(redis.lists.get(JOBS_KEY)).toBeUndefined();
    });

    it('dead-letters a job that keeps killing its worker, rather than looping forever', async () => {
        const redis = fakeRedis([jobJson({ enqueuedAt: 0, attempts: MAX_JOB_ATTEMPTS - 1 })]);
        expect(await reapStaleJobs(redis, now)).toEqual({ requeued: 0, dead: 1 });
        expect(redis.lists.get(JOBS_KEY)).toBeUndefined();
        expect(redis.lists.get(DEAD_KEY)).toHaveLength(1);
    });

    it('drops an unparseable entry instead of retrying it forever', async () => {
        const redis = fakeRedis(['not json']);
        expect(await reapStaleJobs(redis, now)).toEqual({ requeued: 0, dead: 0 });
        expect(redis.lists.get(PROCESSING_KEY)).toEqual([]);
    });

    // Several workers reap on the same interval; without the lock the same abandoned
    // job would be requeued once per worker.
    it('does nothing while another worker holds the reaper lock', async () => {
        const redis = fakeRedis([jobJson({ enqueuedAt: 0 })], true);
        expect(await reapStaleJobs(redis, now)).toEqual({ requeued: 0, dead: 0 });
        expect(redis.lists.get(PROCESSING_KEY)).toHaveLength(1);
    });
});
