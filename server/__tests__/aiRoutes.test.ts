import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAIRouter } from '../ai/routes';
import type { AIProvider } from '../ai/provider';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo } from '../services/profileRepo';

describe('AI completion entitlements', () => {
    const provider: AIProvider = {
        complete: vi.fn(async () => 'suggestion'),
        stream: vi.fn(async () => undefined),
    };

    beforeEach(() => { process.env.DEV_MODE = 'true'; vi.clearAllMocks(); });
    afterEach(() => { delete process.env.DEV_MODE; });

    const app = () => {
        const store = new InMemoryStore();
        const server = express();
        server.use('/api/ai', createAIRouter(store, provider, new StoreProfileRepo(store)));
        return server;
    };

    it('rejects completions for the free plan', async () => {
        const response = await request(app())
            .post('/api/ai/complete')
            .set('X-Dev-User', 'dev-free-user')
            .set('X-Dev-Plan', 'free')
            .send({ prefix: 'const x =', language: 'javascript' });
        expect(response.status).toBe(403);
        expect(provider.complete).not.toHaveBeenCalled();
    });

    it('allows completions for the pro plan', async () => {
        const response = await request(app())
            .post('/api/ai/complete')
            .set('X-Dev-User', 'dev-pro-user')
            .set('X-Dev-Plan', 'pro')
            .send({ prefix: 'const x =', language: 'javascript' });
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ completion: 'suggestion' });
    });

    it.each(['mock', 'disabled', 'live'] as const)('counts provider usage accurately for %s responses', async (mode) => {
        const store = new InMemoryStore();
        const repo = new StoreProfileRepo(store);
        const usage = vi.spyOn(repo, 'incrementUsage').mockResolvedValue(undefined);
        const server = express();
        server.use('/api/ai', createAIRouter(store, { ...provider, mode }, repo));
        const response = await request(server).post('/api/ai/complete')
            .set('X-Dev-User', `dev-${mode}`).set('X-Dev-Plan', 'pro')
            .send({ prefix: 'const x =', language: 'javascript' });
        expect(response.status).toBe(mode === 'disabled' ? 503 : 200);
        expect(usage).toHaveBeenCalledTimes(mode === 'live' ? 1 : 0);
    });
});
