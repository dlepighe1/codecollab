import express from 'express';
import { z } from 'zod';
import { authenticateRequest, type AuthedRequest } from '../auth';
import type { Store } from '../services/redis';
import type { ExecQueue } from '../services/execQueue';
import { createLock } from '../lib/locks';
import { createRateLimiter } from '../lib/rateLimit';
import { consumeDailyQuota } from '../lib/quota';
import { twoSum, hiddenCases, acceptsAnswer } from './catalog';

export function createChallengeRouter(store: Store, queue: ExecQueue, executionReady: () => Promise<boolean>) {
    const router = express.Router();
    const lock = createLock(store);
    const limiter = createRateLimiter(store, 'challenge-submit', 2, 1 / 60);
    router.use(express.json({ limit: '80kb' }), authenticateRequest);
    const key = (req: AuthedRequest) => `challenge:${req.userId}:two-sum:v1`;
    router.get('/', async (req: AuthedRequest, res) => {
        const record = await store.hGetAll(key(req));
        res.json({ challenges: [twoSum], progress: record.result ? JSON.parse(record.result) : null });
    });
    router.use('/:id', (req, res, next) => {
        if (req.params.id !== twoSum.id) { res.status(404).json({ error: 'Challenge not found.' }); return; }
        next();
    });
    router.get('/:id', async (req: AuthedRequest, res) => {
        const record = await store.hGetAll(key(req));
        res.json({ challenge: twoSum, code: record.code ?? twoSum.starterCode, revision: Number(record.revision || 0), result: record.result ? JSON.parse(record.result) : null });
    });
    router.put('/:id/draft', async (req: AuthedRequest, res) => {
        const parsed = z.object({ code: z.string().max(64000), revision: z.number().int().nonnegative() }).safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'Invalid draft.' }); return; }
        await lock.runExclusive(key(req), async () => {
            const revision = Number(await store.hGet(key(req), 'revision') || 0);
            if (revision !== parsed.data.revision) { res.status(409).json({ error: 'This draft changed in another tab. Copy your changes before reloading.' }); return; }
            await store.hSet(key(req), { code: parsed.data.code, revision: String(revision + 1) });
            res.json({ revision: revision + 1 });
        });
    });
    router.post('/:id/submit', async (req: AuthedRequest, res) => {
        const parsed = z.object({ code: z.string().min(1).max(64000) }).safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'Invalid submission.' }); return; }
        if (!(await executionReady())) { res.status(503).json({ error: 'Real execution is unavailable. Your draft is safe; retry when the service recovers.' }); return; }
        if (!(await limiter.take(req.userId!)) || !(await consumeDailyQuota(store, 'challenge', req.userId!, 20))) {
            res.status(429).json({ error: 'Submission limit reached. Please try again later.' }); return;
        }
        // Judge outside the draft lock. Each case runs in the isolated executor;
        // expected answers never enter the user process or the browser bundle.
        let passed = 0;
        for (const input of hiddenCases) {
            const result = await queue.submit({ language: twoSum.language, code: parsed.data.code, stdin: JSON.stringify(input) });
            if (result.stderr.includes('Execution service unavailable') || result.stderr.includes('Execution engine error')) {
                res.status(503).json({ error: 'Execution interrupted. No score was saved; retry later.' }); return;
            }
            if (result.exitCode === 0 && acceptsAnswer(input, result.stdout)) passed++;
        }
        const result = { passed, total: hiddenCases.length, score: Math.round(100 * passed / hiddenCases.length), completed: passed === hiddenCases.length, submittedAt: new Date().toISOString() };
        await lock.runExclusive(key(req), async () => {
            // Keep completion sticky; a later experiment cannot erase a solved attempt.
            const previous = await store.hGet(key(req), 'result');
            const best = previous ? JSON.parse(previous) : null;
            await store.hSet(key(req), { result: JSON.stringify(best?.score > result.score ? best : result), lastResult: JSON.stringify(result) });
        });
        res.json(result);
    });
    router.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
        res.status(503).json({ error: 'Challenge service unavailable. Keep your changes open and retry.' });
    });
    return router;
}
