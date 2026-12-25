import express, { Router } from 'express';
import { z } from 'zod';
import { authenticateRequest, type AuthedRequest } from '../auth';
import { defaultPlan, entitlementsFor, type Plan } from '../lib/entitlements';
import type { ProfileRepo, Settings } from '../services/profileRepo';
import { logger } from '../lib/logger';

const putProfileSchema = z.object({
    displayName: z.string().min(1).max(60).optional(),
    // Same rule as join-room in validation.ts: a stored avatar that rooms refuse would
    // lock its owner out of every room. Empty clears it.
    avatar: z.union([z.literal(''), z.url({ protocol: /^https$/ }).max(512)]).optional(),
}).refine(v => v.displayName !== undefined || v.avatar !== undefined, { message: 'at least one field required' });

const settingsSchema = z.object({
    appearance: z.object({
        appTheme: z.string().max(40), editorTheme: z.string().max(40),
        myCursorColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        participantColors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(12),
    }),
    notifications: z.object({ notifyOnJoin: z.boolean() }),
    privacy: z.object({ requireJoinApproval: z.boolean() }),
});

export function createProfileRouter(repo: ProfileRepo): Router {
    const router = Router();
    router.use(express.json());
    router.use(authenticateRequest);

    router.get('/profile', async (req: AuthedRequest, res) => {
        try {
            const userId = req.userId!;
            const existing = await repo.getProfile(userId);
            if (!existing) {
                // First sight only: seed displayName from the identity (dev
                // userName or Clerk name). Gated on `existing` so a later GET
                // can't clobber a name the user set via PUT /profile back to
                // the identity's — upsertProfile overwrites unconditionally
                // whenever displayName is defined.
                await repo.upsertProfile({ userId, displayName: req.userName || undefined }).catch(err => logger.warn({ err }, 'profile upsert failed'));
            }
            // Repo down: degrade to a default free profile so entitlements still render; /settings surfaces the outage as 500 instead.
            const profile = existing ?? (await repo.getProfile(userId)) ?? { userId, displayName: '', plan: defaultPlan() as Plan };
            // Dev header plan and stored plan can disagree; entitlements already use req.plan, so mirror that in the response too.
            res.json({ profile: { ...profile, plan: req.plan ?? profile.plan }, entitlements: entitlementsFor(req.plan ?? profile.plan) });
        } catch (err) {
            logger.error({ err }, 'GET /profile failed');
            res.status(500).json({ error: 'internal error' });
        }
    });

    router.put('/profile', async (req: AuthedRequest, res) => {
        try {
            const parsed = putProfileSchema.safeParse(req.body);
            if (!parsed.success) {
                const badAvatar = parsed.error.issues.some((issue) => issue.path[0] === 'avatar');
                res.status(400).json({ error: badAvatar ? 'Avatar must be an https:// link.' : 'invalid profile' });
                return;
            }
            await repo.upsertProfile({ userId: req.userId!, ...parsed.data });
            res.status(204).end();
        } catch (err) {
            logger.error({ err }, 'PUT /profile failed');
            res.status(500).json({ error: 'internal error' });
        }
    });

    router.get('/settings', async (req: AuthedRequest, res) => {
        try {
            res.json(await repo.getSettings(req.userId!));
        } catch (err) {
            logger.error({ err }, 'GET /settings failed');
            res.status(500).json({ error: 'internal error' });
        }
    });

    router.put('/settings', async (req: AuthedRequest, res) => {
        try {
            const parsed = settingsSchema.safeParse(req.body);
            if (!parsed.success) { res.status(400).json({ error: 'invalid settings' }); return; }
            await repo.putSettings(req.userId!, parsed.data as Settings);
            res.status(204).end();
        } catch (err) {
            logger.error({ err }, 'PUT /settings failed');
            res.status(500).json({ error: 'internal error' });
        }
    });

    router.get('/usage', async (req: AuthedRequest, res) => {
        try {
            const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
            res.json(await repo.getUsage(req.userId!, days));
        } catch (err) {
            logger.error({ err }, 'GET /usage failed');
            res.status(500).json({ error: 'internal error' });
        }
    });

    return router;
}
