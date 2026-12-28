// Standalone code-execution worker (run one or more: `npm run worker`).
//
// Consumes jobs the server LPUSHes to exec:jobs, runs each through the SAME
// executor factory the inline path uses (Piston/Judge0/Mock via EXECUTOR), and
// publishes the result back keyed by jobId. Only runs in Redis queue mode — it
// needs REDIS_URL.
//
// Why: decouples execution from the web/socket server. A 30s run never blocks that
// event loop, and execution scales by adding workers independently of the number of
// web instances. Adapted from ayush-oswal/Collaborative-code-editor's worker, but
// reusing our executor abstraction instead of hardcoding Judge0.
//
// Delivery guarantees, and where they stop:
//   - Jobs are taken with BLMOVE onto a processing list, so a worker that dies
//     mid-run leaves the job on record instead of vaporising it. The reaper
//     requeues anything stuck there past STALE_JOB_MS, up to MAX_JOB_ATTEMPTS,
//     then parks it on the dead list.
//   - Results are BOTH published and parked in a short-lived key, so a submitter
//     whose subscriber was reconnecting during the PUBLISH can still recover it.
//   - This is at-least-once, not exactly-once: a job requeued after a false-positive
//     stall can run twice. Code execution here is side-effect-free and the
//     submitter settles on the first result it sees, so a duplicate is wasted work,
//     not a wrong answer.
import IORedis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createExecutor } from './services/executor';
import {
    JOBS_KEY, PROCESSING_KEY, DEAD_KEY, WORKERS_KEY, RESULTS_CHANNEL,
    RESULT_TTL_MS, STALE_JOB_MS, MAX_JOB_ATTEMPTS, resultKey, processJob,
    type ExecJob,
} from './services/execQueue';
import { logger } from './lib/logger';

const WORKER_ID = process.env.WORKER_ID || `${process.pid}-${randomUUID().slice(0, 8)}`;
const HEARTBEAT_INTERVAL_MS = 10_000;
const HEARTBEAT_STALE_MS = 60_000;
const REAP_INTERVAL_MS = 30_000;

const log = logger.child({ component: 'exec-worker', workerId: WORKER_ID });

// Requeue jobs abandoned by a dead worker. Runs under a short Redis lock so that
// with several workers only one reaps at a time and a job is never requeued twice.
export async function reapStaleJobs(redis: IORedis, now = Date.now()): Promise<{ requeued: number; dead: number }> {
    const acquired = await redis.set('lock:exec-reaper', WORKER_ID, 'PX', REAP_INTERVAL_MS, 'NX');
    if (!acquired) return { requeued: 0, dead: 0 };

    let requeued = 0;
    let dead = 0;
    for (const raw of await redis.lrange(PROCESSING_KEY, 0, -1)) {
        let job: ExecJob;
        try { job = JSON.parse(raw); } catch {
            await redis.lrem(PROCESSING_KEY, 1, raw);
            continue;
        }
        const startedAt = job.enqueuedAt ?? 0;
        if (now - startedAt < STALE_JOB_MS) continue;

        // Remove the exact entry first: if it is already gone, another reaper (or the
        // worker finishing late) got there first and we must not duplicate it.
        if ((await redis.lrem(PROCESSING_KEY, 1, raw)) === 0) continue;

        const attempts = (job.attempts ?? 0) + 1;
        if (attempts >= MAX_JOB_ATTEMPTS) {
            await redis.lpush(DEAD_KEY, JSON.stringify({ ...job, attempts }));
            await redis.ltrim(DEAD_KEY, 0, 999);
            dead += 1;
            log.error({ jobId: job.jobId, attempts }, 'exec job exhausted its retries; moved to the dead list');
        } else {
            await redis.lpush(JOBS_KEY, JSON.stringify({ ...job, attempts, enqueuedAt: now }));
            requeued += 1;
            log.warn({ jobId: job.jobId, attempts }, 'requeued an exec job abandoned by a dead worker');
        }
    }
    if (requeued || dead) log.info({ requeued, dead }, 'reaper pass complete');
    return { requeued, dead };
}

async function startWorker(): Promise<void> {
    const url = process.env.REDIS_URL;
    if (!url) {
        log.error('REDIS_URL is not set — the worker only runs in Redis queue mode. Exiting.');
        process.exit(1);
    }

    const executor = createExecutor();
    // Dedicated blocking connection: maxRetriesPerRequest must be null so ioredis
    // never aborts the long-lived BLMOVE. A separate connection carries results,
    // heartbeats and reaper traffic, which must not queue behind the blocking read.
    const blocking = new IORedis(url, { maxRetriesPerRequest: null });
    const publisher = new IORedis(url, { maxRetriesPerRequest: 3 });
    // Route connection errors through our logger — without a listener ioredis prints
    // raw "[ioredis] Unhandled error event" lines on every retry.
    blocking.on('error', (err) => log.warn({ err: err.message }, 'redis (blocking) error; retrying'));
    publisher.on('error', (err) => log.warn({ err: err.message }, 'redis (publisher) error; retrying'));

    let running = true;

    // Heartbeat: lets /ready distinguish "no worker at all" (every run will time out
    // after 45s) from "workers are up and simply busy".
    const heartbeat = setInterval(() => {
        void (async () => {
            try {
                await publisher.zadd(WORKERS_KEY, Date.now(), WORKER_ID);
                await publisher.zremrangebyscore(WORKERS_KEY, 0, Date.now() - HEARTBEAT_STALE_MS);
            } catch (err) { log.warn({ err }, 'heartbeat failed'); }
        })();
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    const reaper = setInterval(() => {
        void reapStaleJobs(publisher).catch((err) => log.warn({ err }, 'reaper pass failed'));
    }, REAP_INTERVAL_MS);
    reaper.unref();

    const shutdown = async () => {
        if (!running) return;
        running = false;
        log.info('exec worker shutting down');
        clearInterval(heartbeat);
        clearInterval(reaper);
        // Stop advertising immediately so readiness reflects reality during a rollout.
        await publisher.zrem(WORKERS_KEY, WORKER_ID).catch(() => 0);
        // Not quit(): it would queue behind an idle worker's endless BLMOVE and never run.
        blocking.disconnect();
        await publisher.quit().catch(() => 0);
        process.exit(0);
    };
    process.on('SIGINT', () => { void shutdown(); });
    process.on('SIGTERM', () => { void shutdown(); });

    await publisher.zadd(WORKERS_KEY, Date.now(), WORKER_ID).catch(() => 0);
    log.info('exec worker started; waiting for jobs');

    while (running) {
        let raw: string | null = null;
        try {
            // Atomically take the oldest job AND record it as in-flight. Blocks until a
            // job arrives (timeout 0), so an idle worker costs ~nothing.
            raw = await blocking.blmove(JOBS_KEY, PROCESSING_KEY, 'RIGHT', 'LEFT', 0);
            if (!raw) continue;

            const envelope = await processJob(executor, raw);
            if (envelope) {
                const payload = JSON.stringify(envelope);
                // Park first, then publish: a subscriber that misses the PUBLISH can
                // still find the parked copy, but a parked copy written after a
                // successful publish would just be litter waiting on its TTL.
                await publisher.rpush(resultKey(envelope.jobId), payload);
                await publisher.pexpire(resultKey(envelope.jobId), RESULT_TTL_MS);
                await publisher.publish(RESULTS_CHANNEL, payload);
            }
            // Done either way — an unparseable job must not be reaped forever.
            await publisher.lrem(PROCESSING_KEY, 1, raw);
            raw = null;
        } catch (err) {
            if (!running) break;
            log.error({ err }, 'exec worker loop error; retrying shortly');
            // Leave `raw` on the processing list: the reaper owns it from here.
            await new Promise((r) => setTimeout(r, 1000));
        }
    }
}

// Only start when executed directly (`npm run worker`). Importing this module — as
// the reaper's tests do — must not spin up a worker or exit the process.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) startWorker().catch((err) => { log.error({ err }, 'exec worker crashed'); process.exit(1); });
