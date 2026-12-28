import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    InProcessExecQueue,
    RedisExecQueue,
    processJob,
    JOBS_KEY,
    RESULTS_CHANNEL,
    type QueuePublisher,
    type QueueSubscriber,
    type ExecJob,
} from '../services/execQueue';
import type { CodeExecutor, ExecResult } from '../services/executor';

const okResult: ExecResult = { stdout: 'hi\n', stderr: '', exitCode: 0 };

function mockExecutor(result: ExecResult | (() => Promise<ExecResult>)): CodeExecutor {
    return { execute: vi.fn(async () => (typeof result === 'function' ? result() : result)) };
}

// Fakes capturing what the queue does, and letting the test drive the sub channel.
function fakes() {
    let listener: ((channel: string, message: string) => void) | undefined;
    const pub: QueuePublisher & { pushed: string[] } = {
        pushed: [],
        lpush: vi.fn(async (_key: string, value: string) => { pub.pushed.push(value); return 1; }),
        quit: vi.fn(async () => 'OK'),
    };
    const sub: QueueSubscriber & { subscribed: string[]; emit: (msg: string) => void } = {
        subscribed: [],
        subscribe: vi.fn(async (channel: string) => { sub.subscribed.push(channel); return 1; }),
        on: (_event, l) => { listener = l; },
        quit: vi.fn(async () => 'OK'),
        emit: (msg: string) => listener?.(RESULTS_CHANNEL, msg),
    };
    return { pub, sub };
}

describe('InProcessExecQueue', () => {
    it('bounds concurrency and releases capacity after completion', async () => {
        let release!: (value: ExecResult) => void;
        const pending = new Promise<ExecResult>(resolve => { release = resolve; });
        const queue = new InProcessExecQueue(mockExecutor(() => pending));
        const jobs = Array.from({ length: 8 }, () => queue.submit({ language: 'javascript', code: '' }));
        await expect(queue.submit({ language: 'javascript', code: '' })).rejects.toThrow('capacity');
        release(okResult); await Promise.all(jobs);
        await expect(queue.submit({ language: 'javascript', code: '' })).resolves.toEqual(okResult);
    });
    it('runs the executor directly and returns its result', async () => {
        const exec = mockExecutor(okResult);
        const queue = new InProcessExecQueue(exec);
        const result = await queue.submit({ language: 'python', code: 'print(1)' });
        expect(result).toEqual(okResult);
        expect(exec.execute).toHaveBeenCalledWith({ language: 'python', code: 'print(1)' });
    });
});

describe('RedisExecQueue', () => {
    it('rejects an atomic queue capacity failure without hanging', async () => {
        const { pub, sub } = fakes();
        pub.eval = vi.fn(async () => { throw new Error('Execution queue full'); });
        const queue = new RedisExecQueue(pub, sub);
        await expect(queue.submit({ language: 'javascript', code: '' })).rejects.toThrow('queue full');
        expect(pub.lpush).not.toHaveBeenCalled();
        await queue.close();
    });
    it('LPUSHes a job and subscribes to the results channel', async () => {
        const { pub, sub } = fakes();
        new RedisExecQueue(pub, sub);
        // subscription happens in the constructor (async) — let it settle.
        await Promise.resolve();
        expect(sub.subscribed).toContain(RESULTS_CHANNEL);

        const queue = new RedisExecQueue(pub, sub);
        void queue.submit({ language: 'javascript', code: 'console.log(1)' });
        expect(pub.lpush).toHaveBeenCalledWith(JOBS_KEY, expect.any(String));
        const job: ExecJob = JSON.parse(pub.pushed.at(-1)!);
        expect(job.language).toBe('javascript');
        expect(job.code).toBe('console.log(1)');
        expect(job.jobId).toBeTruthy();
    });

    it('resolves the matching submit when the worker publishes that jobId', async () => {
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub);
        const pending = queue.submit({ language: 'python', code: 'print(2)' });
        const job: ExecJob = JSON.parse(pub.pushed.at(-1)!);

        const workerResult: ExecResult = { stdout: '2\n', stderr: '', exitCode: 0 };
        sub.emit(JSON.stringify({ jobId: job.jobId, result: workerResult }));
        await expect(pending).resolves.toEqual(workerResult);
    });

    it('ignores results for a different jobId', async () => {
        vi.useFakeTimers();
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub, 1000);
        const pending = queue.submit({ language: 'python', code: 'print(3)' });
        const rejected = expect(pending).rejects.toThrow(/timeout/);

        sub.emit(JSON.stringify({ jobId: 'someone-elses-job', result: okResult }));
        // Still unresolved → the timeout must fire.
        vi.advanceTimersByTime(1000);
        await rejected;
        vi.useRealTimers();
    });

    it('rejects on timeout so the handler can report executor-down', async () => {
        vi.useFakeTimers();
        const { pub, sub } = fakes();
        const queue = new RedisExecQueue(pub, sub, 500);
        const pending = queue.submit({ language: 'python', code: 'print(4)' });
        const assertion = expect(pending).rejects.toThrow(/worker timeout/);
        vi.advanceTimersByTime(500);
        await assertion;
        vi.useRealTimers();
    });
});

describe('processJob (worker side)', () => {
    it('runs the executor and returns the result envelope keyed by jobId', async () => {
        const exec = mockExecutor(okResult);
        const raw = JSON.stringify({ jobId: 'j1', language: 'python', code: 'print(1)' });
        const envelope = await processJob(exec, raw);
        expect(envelope).toEqual({ jobId: 'j1', result: okResult });
    });

    it('returns null for an unparseable job', async () => {
        const exec = mockExecutor(okResult);
        expect(await processJob(exec, 'not json')).toBeNull();
    });

    it('returns null for a job missing a jobId', async () => {
        const exec = mockExecutor(okResult);
        expect(await processJob(exec, JSON.stringify({ language: 'python', code: 'x' }))).toBeNull();
    });

    it('turns an executor crash into a non-zero result instead of throwing', async () => {
        const exec: CodeExecutor = { execute: vi.fn(async () => { throw new Error('boom'); }) };
        const raw = JSON.stringify({ jobId: 'j2', language: 'python', code: 'print(1)' });
        const envelope = await processJob(exec, raw);
        expect(envelope?.jobId).toBe('j2');
        expect(envelope?.result.exitCode).toBe(1);
        expect(envelope?.result.stderr).toMatch(/error/i);
    });
});
