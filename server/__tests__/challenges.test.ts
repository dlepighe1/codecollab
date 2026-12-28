import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createChallengeRouter } from '../challenges/routes';
import { acceptsAnswer, hiddenCases, twoSum } from '../challenges/catalog';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo } from '../services/profileRepo';
import { recordActiveMinute } from '../lib/activity';

describe('challenge vertical slice', () => {
    beforeEach(() => vi.stubEnv('DEV_MODE', 'true'));
    afterEach(() => vi.unstubAllEnvs());
    function setup(ready = true) {
        const store = new InMemoryStore();
        const queue = { close: async () => {}, submit: vi.fn(async ({ stdin, code }: { stdin?: string; code: string }) => {
            const { nums, target } = JSON.parse(stdin!);
            let answer: number[] = [];
            if (code === 'correct') for (let a = 0; a < nums.length; a++) for (let b = a + 1; b < nums.length; b++) if (nums[a] + nums[b] === target) answer = [a, b];
            return { stdout: JSON.stringify(answer), stderr: '', exitCode: 0 };
        }) };
        const app = express(); app.use('/api/challenges', createChallengeRouter(store, queue, async () => ready));
        return { app, store, queue };
    }
    it('does not expose hidden checks and requires authentication', async () => {
        const { app } = setup();
        expect((await request(app).get('/api/challenges')).status).toBe(401);
        const response = await request(app).get('/api/challenges').set('X-Dev-User', 'dev-a');
        expect(response.body.challenges).toEqual([twoSum]);
        expect(JSON.stringify(response.body)).not.toContain('-1000000,1000000');
    });
    it('isolates user drafts and rejects stale revisions', async () => {
        const { app } = setup();
        const save = () => request(app).put('/api/challenges/two-sum/draft').set('X-Dev-User', 'dev-a').send({ code: 'draft', revision: 0 });
        expect((await save()).status).toBe(200);
        expect((await save()).status).toBe(409);
        expect((await request(app).get('/api/challenges/two-sum').set('X-Dev-User', 'dev-a')).body.code).toBe('draft');
        expect((await request(app).get('/api/challenges/two-sum').set('X-Dev-User', 'dev-b')).body.code).toBe(twoSum.starterCode);
    });
    it('scores checks on the server and retains best completion', async () => {
        const { app, queue } = setup();
        const submit = (code: string) => request(app).post('/api/challenges/two-sum/submit').set('X-Dev-User', 'dev-a').send({ code });
        expect((await submit('correct')).body).toMatchObject({ score: 100, completed: true, passed: 8 });
        expect(queue.submit).toHaveBeenCalledTimes(8);
        expect((await submit('wrong')).body).toMatchObject({ score: 0, completed: false });
        expect((await request(app).get('/api/challenges').set('X-Dev-User', 'dev-a')).body.progress.completed).toBe(true);
    });
    it('never scores a mock or offline executor and rejects unknown challenges', async () => {
        const { app, queue } = setup(false);
        expect((await request(app).post('/api/challenges/two-sum/submit').set('X-Dev-User', 'dev-a').send({ code: 'correct' })).status).toBe(503);
        expect(queue.submit).not.toHaveBeenCalled();
        expect((await request(app).get('/api/challenges/missing').set('X-Dev-User', 'dev-a')).status).toBe(404);
    });
    it('validates indices, duplicates, types and extra output', () => {
        const input = hiddenCases[0];
        expect(acceptsAnswer(input, '[1,0]')).toBe(true);
        for (const value of ['[0,0]', '[0,9]', '["0",1]', '[0,1,2]', 'debug\n[0,1]', 'null']) expect(acceptsAnswer(input, value)).toBe(false);
    });
});

it('counts foreground minute buckets once across tabs and nodes', async () => {
    const store = new InMemoryStore(); const repo = new StoreProfileRepo(store);
    await Promise.all(Array.from({ length: 6 }, () => recordActiveMinute(store, repo, 'dev-a', 60000)));
    await recordActiveMinute(store, repo, 'dev-a', 120000);
    expect((await repo.getUsage('dev-a', 1))[0].activeMinutes).toBe(2);
});
