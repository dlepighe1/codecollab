// Execution queue: the seam between the socket handler and the code executor.
//
// Two implementations, chosen at boot by whether REDIS_URL is set:
//   - InProcessExecQueue: run the executor right here (default, no Redis, no worker).
//   - RedisExecQueue:      hand the job to a separate worker over Redis and await
//                          the result via pub/sub. Decouples long runs from the
//                          web/socket server and lets execution scale by adding
//                          workers (see server/worker.ts).
//
// The socket handler calls submit() the same way regardless — the ack contract to
// the client is identical in both modes. Pattern adapted from
// github.com/ayush-oswal/Collaborative-code-editor (queue + worker + pub/sub),
// but reusing our executor abstraction, quotas, and auth rather than hardcoding Judge0.
import IORedis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { logger } from '../lib/logger';
import type { CodeExecutor, ExecRequest, ExecResult } from './executor';

// Too many runs in flight. Distinct from an outage: the engine is healthy and the user
// only has to try again.
export class ExecBusyError extends Error {
    constructor(message = 'Execution capacity reached. Retry shortly.') { super(message); }
}

// Redis keys shared by the server (producer) and the worker (consumer).
export const JOBS_KEY = 'exec:jobs';
// In-flight jobs live here between BLMOVE and completion. A plain BRPOP removes the
// job from Redis the instant a worker takes it, so a worker that dies mid-run takes
// the job with it and the user just waits out the 45s timeout. Moving it to a
// processing list instead means a crashed worker's job is still on record and can be
// requeued by the reaper.
export const PROCESSING_KEY = 'exec:processing';
// Jobs that exhausted their retries. Kept, not dropped, so they can be inspected.
export const DEAD_KEY = 'exec:dead';
// Heartbeat set (sorted by last-seen ms) so /ready can tell "no worker is running"
// apart from "the worker is busy".
export const WORKERS_KEY = 'exec:workers';
export const RESULTS_CHANNEL = 'exec:results';
// A worker publishes AND parks the result here. Pub/sub has no delivery guarantee:
// if the server's subscriber connection is reconnecting at the moment the worker
// publishes, that result is gone forever. The parked copy is the safety net the
// submitter checks before giving up.
export const resultKey = (jobId: string) => `exec:result:${jobId}`;
export const RESULT_TTL_MS = 120_000;
// Longer than the executors' own 35s request timeout, so a legitimately slow run is
// never mistaken for a dead worker.
export const STALE_JOB_MS = 90_000;
export const MAX_JOB_ATTEMPTS = 3;

export interface ExecJob { jobId: string; language: string; code: string; stdin?: string; enqueuedAt?: number; attempts?: number; }
export interface ExecJobResult { jobId: string; result: ExecResult; }

export interface ExecQueue {
    submit(req: ExecRequest): Promise<ExecResult>;
    close(): Promise<void>;
}

// Default path: no Redis, no worker — run the executor in this process.
// Behaviourally identical to calling executor.execute() directly, so local dev
// and the room smoke test are unchanged when REDIS_URL is absent.
export class InProcessExecQueue implements ExecQueue {
    private active = 0;
    constructor(private executor: CodeExecutor) {}
    async submit(req: ExecRequest): Promise<ExecResult> {
        if (this.active >= 8) throw new ExecBusyError();
        this.active++;
        try { return await this.executor.execute(req); }
        finally { this.active--; }
    }
    async close(): Promise<void> { /* nothing to tear down */ }
}

// The slice of an ioredis connection each RedisExecQueue role needs. Narrow
// interfaces so the queue can be unit-tested with fakes (no live Redis).
export interface QueuePublisher {
    eval?(script: string, keys: number, ...args: (string | number)[]): Promise<unknown>;
    lpush(key: string, value: string): Promise<number>;
    // Optional: used only to recover a result the pub/sub delivery missed.
    lpop?(key: string): Promise<string | null>;
    quit(): Promise<unknown>;
}
export interface QueueSubscriber {
    subscribe(channel: string): Promise<unknown>;
    on(event: 'message', listener: (channel: string, message: string) => void): void;
    quit(): Promise<unknown>;
}

// Decoupled path: LPUSH the job, then wait for a worker to PUBLISH the result on
// a shared channel, correlated by jobId. One persistent subscriber connection
// serves all in-flight submits (a correlation-id RPC over pub/sub), so a busy
// server holds a single extra connection rather than one-per-request. Quota-light
// on managed Redis (Upstash): ~one LPUSH per submit, one PUBLISH per result.
export class RedisExecQueue implements ExecQueue {
    private pending = new Map<string, { resolve: (r: ExecResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();

    constructor(
        private pub: QueuePublisher,
        private sub: QueueSubscriber,
        private timeoutMs = 45_000,
    ) {
        this.sub.on('message', (_channel, message) => this.onResult(message));
        this.sub.subscribe(RESULTS_CHANNEL).catch((err) => logger.error({ err }, 'exec results subscribe failed'));
    }

    private onResult(message: string): void {
        let parsed: ExecJobResult;
        try { parsed = JSON.parse(message); } catch { return; }
        const waiter = this.pending.get(parsed.jobId);
        if (!waiter) return; // not ours (another instance settled it) or already timed out
        this.pending.delete(parsed.jobId);
        clearTimeout(waiter.timer);
        waiter.resolve(parsed.result);
    }

    submit(req: ExecRequest): Promise<ExecResult> {
        if (this.pending.size >= 100) return Promise.reject(new ExecBusyError());
        const jobId = randomUUID();
        const job: ExecJob = { jobId, language: req.language, code: req.code, ...(req.stdin !== undefined ? { stdin: req.stdin } : {}), enqueuedAt: Date.now(), attempts: 0 };
        return new Promise<ExecResult>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.pending.delete(jobId);
                // Before declaring failure, check the parked copy: the job may have run
                // fine and only the PUBLISH have been missed (subscriber reconnecting).
                void this.recoverParkedResult(jobId).then((recovered) => {
                    if (recovered) { resolve(recovered); return; }
                    // Rejecting routes to the handler's catch → 'executor-down' ack.
                    reject(new Error('exec worker timeout — no result in time (is `npm run worker` running?)'));
                });
            }, this.timeoutMs);
            this.pending.set(jobId, { resolve, reject, timer });
            const enqueue = this.pub.eval
                ? this.pub.eval("if redis.call('LLEN', KEYS[1]) >= 100 then return redis.error_reply('Execution queue full') end return redis.call('LPUSH', KEYS[1], ARGV[1])", 1, JOBS_KEY, JSON.stringify(job))
                : this.pub.lpush(JOBS_KEY, JSON.stringify(job));
            enqueue.catch((err) => {
                this.pending.delete(jobId);
                clearTimeout(timer);
                if (String(err).includes('Execution queue full')) { reject(new ExecBusyError('Execution queue full')); return; }
                reject(err instanceof Error ? err : new Error(String(err)));
            });
        });
    }

    private async recoverParkedResult(jobId: string): Promise<ExecResult | null> {
        if (typeof this.pub.lpop !== 'function') return null;
        try {
            const raw = await this.pub.lpop(resultKey(jobId));
            if (!raw) return null;
            const parsed = JSON.parse(raw) as ExecJobResult;
            logger.warn({ jobId }, 'exec result recovered from the parked copy — the pub/sub delivery was missed');
            return parsed.result;
        } catch (err) {
            logger.warn({ err, jobId }, 'parked exec result lookup failed');
            return null;
        }
    }

    async close(): Promise<void> {
        for (const [, w] of this.pending) { clearTimeout(w.timer); w.reject(new Error('Execution server is shutting down. Retry shortly.')); }
        this.pending.clear();
        await Promise.allSettled([this.sub.quit(), this.pub.quit()]);
    }
}

// Worker-side counterpart of submit(): run one job to completion and produce the
// envelope to publish back. Redis-agnostic (executor injected) so it's unit-tested
// with a mock executor. Never throws — an executor failure becomes a non-zero
// ExecResult so the waiting client still gets an ack rather than hanging.
export async function processJob(executor: CodeExecutor, raw: string): Promise<ExecJobResult | null> {
    let job: ExecJob;
    try { job = JSON.parse(raw); } catch (err) { logger.error({ err }, 'exec-worker: dropping unparseable job'); return null; }
    if (!job.jobId) { logger.error('exec-worker: dropping job with no jobId'); return null; }
    try {
        const result = await executor.execute({ language: job.language, code: job.code, ...(job.stdin !== undefined ? { stdin: job.stdin } : {}) });
        return { jobId: job.jobId, result };
    } catch (err) {
        logger.error({ err, jobId: job.jobId }, 'exec-worker: executor failed');
        return { jobId: job.jobId, result: { stdout: '', stderr: 'Execution engine error.', exitCode: 1 } };
    }
}

// Build the queue for this environment. `useRedis` should reflect whether the
// store actually connected to Redis (not merely that REDIS_URL is set), so an
// unreachable Redis at boot degrades to in-process execution consistently with
// the store's own in-memory fallback — collaboration and execution never diverge.
// The executor is only used by the in-process path.
//
// The decoupled worker is OPT-IN (EXEC_WORKER=true), not implied by Redis. Deriving
// it from REDIS_URL alone made a single-process `npm run dev:all` look healthy while
// every run silently queued to a worker nobody had started, so Run Code just spun for
// 45s and failed. Redis is wanted for room state long before a second process is; the
// two decisions are now independent. Set EXEC_WORKER=true (and run `npm run worker`)
// when you actually want execution scaled out.
export function createExecQueue(executor: CodeExecutor, useRedis: boolean): ExecQueue {
    if (useRedis && process.env.REDIS_URL && process.env.EXEC_WORKER === 'true') {
        const pub = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: 3 });
        // Subscriber connection stays in subscribe mode; null retries so ioredis
        // never aborts it mid-subscription.
        const sub = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
        // Route connection errors through our logger — without a listener ioredis
        // prints raw "[ioredis] Unhandled error event" lines on every retry.
        pub.on('error', (err) => logger.warn({ err: err.message }, 'exec-queue redis (pub) error; retrying'));
        sub.on('error', (err) => logger.warn({ err: err.message }, 'exec-queue redis (sub) error; retrying'));
        logger.info('using Redis exec queue (decoupled worker) — start it with `npm run worker`');
        return new RedisExecQueue(pub as unknown as QueuePublisher, sub as unknown as QueueSubscriber);
    }
    logger.info('using in-process exec queue (set EXEC_WORKER=true + `npm run worker` to decouple)');
    return new InProcessExecQueue(executor);
}
