import express, { Router, type Response } from 'express';
import { z } from 'zod';
import type { Store } from '../services/redis';
import type { AIProvider } from './provider';
import { chatMessages, actionMessages, errorMessages, completionMessages } from './prompts';
import { authenticateRequest, type AuthedRequest } from '../auth';
import { consumeDailyQuota } from '../lib/quota';
import { entitlementsFor } from '../lib/entitlements';
import { createRateLimiter } from '../lib/rateLimit';
import { logger } from '../lib/logger';
import type { ProfileRepo } from '../services/profileRepo';

const AI_COMPLETE_DAILY_LIMIT = Number(process.env.AI_COMPLETE_DAILY_LIMIT) || 200;
const AI_COMPLETION_MODEL = process.env.AI_COMPLETION_MODEL;

const message = z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(16_000) });
const bodies = {
    chat: z.object({
        messages: z.array(message).min(1).max(24),
        context: z.object({ language: z.string().max(32), code: z.string().max(64_000) }).optional(),
    }),
    action: z.object({ action: z.enum(['explain', 'fix']), code: z.string().min(1).max(64_000), language: z.string().max(32) }),
    explainError: z.object({ code: z.string().max(64_000), stderr: z.string().min(1).max(16_000), language: z.string().max(32) }),
    complete: z.object({ prefix: z.string().max(16_000), suffix: z.string().max(4_000).optional(), language: z.string().max(32) }),
};

export function createAIRouter(store: Store, provider: AIProvider, repo: ProfileRepo): Router {
    const router = Router();
    // Shared across instances when Redis is the live store: a per-process bucket would
    // let one user get 20/min PER INSTANCE, which is exactly the ceiling the upstream
    // provider enforces on the whole account.
    const bucket = createRateLimiter(store, 'ai', 20, 20 / 60); // OpenRouter free tier is 20/min
    router.use(express.json({ limit: '256kb' }));
    router.use(authenticateRequest);
    router.use((_req, res, next) => {
        if (provider.mode === 'disabled') { res.status(503).json({ error: 'AI assistance is disabled for this deployment.' }); return; }
        next();
    });

    const userId = (req: AuthedRequest) => req.userId as string;

    const guard = async (req: AuthedRequest, res: Response, scope: string, limit: number): Promise<boolean> => {
        const uid = userId(req);
        if (!(await bucket.take(uid))) {
            res.status(429).json({ error: 'Slow down — AI rate limit is 20 requests/minute.' });
            return false;
        }
        if (!(await consumeDailyQuota(store, scope, uid, limit))) {
            res.status(429).json({ error: 'Daily AI quota reached. Resets at midnight UTC.' });
            return false;
        }
        return true;
    };

    router.post('/chat', async (req: AuthedRequest, res) => {
        const parsed = bodies.chat.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!(await guard(req, res, 'ai', entitlementsFor(req.plan!).aiDailyLimit))) return;
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        try {
            await provider.stream(chatMessages(parsed.data.messages, parsed.data.context), { maxTokens: 1024 },
                (delta) => res.write(`data: ${JSON.stringify({ delta })}\n\n`));
            // Streaming route: counted once here, on successful stream completion
            // (there's no other single point to hook — see report for rationale).
            if (provider.mode !== "mock" && provider.mode !== "disabled") repo.incrementUsage(userId(req), { aiCalls: 1 }).catch(err => logger.warn({ err }, 'usage aiCalls failed'));
        } catch (err) {
            logger.error({ err }, 'ai chat stream failed');
            res.write(`data: ${JSON.stringify({ error: 'AI is busy — try again shortly.' })}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
    });

    router.post('/action', async (req: AuthedRequest, res) => {
        const parsed = bodies.action.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!(await guard(req, res, 'ai', entitlementsFor(req.plan!).aiDailyLimit))) return;
        try {
            const { action, code, language } = parsed.data;
            const text = await provider.complete(actionMessages(action, code, language), { maxTokens: 1024 });
            res.json({ text });
            if (provider.mode !== "mock" && provider.mode !== "disabled") repo.incrementUsage(userId(req), { aiCalls: 1 }).catch(err => logger.warn({ err }, 'usage aiCalls failed'));
        } catch (err) {
            logger.error({ err }, 'ai action failed');
            res.status(502).json({ error: 'AI is busy — try again shortly.' });
        }
    });

    router.post('/explain-error', async (req: AuthedRequest, res) => {
        const parsed = bodies.explainError.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!(await guard(req, res, 'ai', entitlementsFor(req.plan!).aiDailyLimit))) return;
        try {
            const { code, stderr, language } = parsed.data;
            const text = await provider.complete(errorMessages(code, stderr, language), { maxTokens: 1024 });
            res.json({ text });
            if (provider.mode !== "mock" && provider.mode !== "disabled") repo.incrementUsage(userId(req), { aiCalls: 1 }).catch(err => logger.warn({ err }, 'usage aiCalls failed'));
        } catch (err) {
            logger.error({ err }, 'ai explain-error failed');
            res.status(502).json({ error: 'AI is busy — try again shortly.' });
        }
    });

    router.post('/complete', async (req: AuthedRequest, res) => {
        const parsed = bodies.complete.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!entitlementsFor(req.plan!).aiCompletions) {
            res.status(403).json({ error: 'AI completions are not included in this plan.' });
            return;
        }
        if (!(await guard(req, res, 'ai-complete', AI_COMPLETE_DAILY_LIMIT))) return;
        try {
            const completion = await provider.complete(
                completionMessages(parsed.data.prefix, parsed.data.suffix ?? '', parsed.data.language),
                { maxTokens: 64, model: AI_COMPLETION_MODEL });
            res.json({ completion: completion.replace(/^```[\w]*\n?|```$/g, '') });
            if (provider.mode !== "mock" && provider.mode !== "disabled") repo.incrementUsage(userId(req), { aiCalls: 1 }).catch(err => logger.warn({ err }, 'usage aiCalls failed'));
        } catch {
            res.json({ completion: '' }); // silent failure is correct UX for ghost text
        }
    });

    return router;
}
