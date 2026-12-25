import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo, DEFAULT_SETTINGS } from '../services/profileRepo';
import { createProfileRouter } from '../profile/routes';

function makeApp() {
    process.env.DEV_MODE = 'true';
    const repo = new StoreProfileRepo(new InMemoryStore());
    const app = express();
    // No app-level express.json() on purpose: the router must parse its own
    // bodies (regression pin for the missing-parser bug found by profile-smoke).
    app.use('/api', createProfileRouter(repo));
    return { app, repo };
}
const dev = (r: request.Test) => r.set('X-Dev-User', 'dev-tester').set('X-Dev-Plan', 'pro');

describe('profile routes', () => {
    const saved = { ...process.env };
    let app: express.Express;
    beforeEach(() => { ({ app } = makeApp()); });
    afterEach(() => { process.env = { ...saved }; });

    it('rejects unauthenticated requests', async () => {
        await request(app).get('/api/profile').expect(401);
    });
    it('GET /api/profile upserts on first sight and returns profile + entitlements', async () => {
        const res = await dev(request(app).get('/api/profile')).expect(200);
        expect(res.body.profile.userId).toBe('dev-tester');
        expect(res.body.entitlements.aiCompletions).toBe(true);
    });
    it('GET /api/profile carries the identity display name through on first sight', async () => {
        // Dev identities default to userName 'Dev User' (server/auth.ts resolveDevIdentity)
        // when X-Dev-User is set without an accompanying name.
        const res = await dev(request(app).get('/api/profile')).expect(200);
        expect(res.body.profile.displayName).toBe('Dev User');
    });
    it('PUT /api/profile rejects unauthenticated requests', async () => {
        await request(app).put('/api/profile').send({ displayName: 'X' }).expect(401);
    });
    it('PUT /api/profile rejects an empty object', async () => {
        await dev(request(app).put('/api/profile').send({})).expect(400);
    });
    it('PUT /api/profile rejects a bad shape', async () => {
        await dev(request(app).put('/api/profile').send({ avatar: 'not-a-url' })).expect(400);
    });
    it('PUT /api/profile accepts an empty avatar, as the account page sends without one', async () => {
        await dev(request(app).put('/api/profile').send({ displayName: 'Ada', avatar: 'https://x.test/a.png' })).expect(204);
        await dev(request(app).put('/api/profile').send({ displayName: 'Ada', avatar: '' })).expect(204);
        const res = await dev(request(app).get('/api/profile')).expect(200);
        expect(res.body.profile.avatar).toBeUndefined();
    });
    it('PUT /api/profile refuses avatars that join-room would reject', async () => {
        const res = await dev(request(app).put('/api/profile').send({ avatar: 'http://x.test/a.png' })).expect(400);
        expect(res.body.error).toContain('https://');
    });
    it('PUT /api/profile updates displayName; GET reflects it', async () => {
        await dev(request(app).put('/api/profile').send({ displayName: 'Ada Lovelace' })).expect(204);
        const res = await dev(request(app).get('/api/profile')).expect(200);
        expect(res.body.profile.displayName).toBe('Ada Lovelace');
    });
    it('GET settings returns defaults; PUT round-trips', async () => {
        const get1 = await dev(request(app).get('/api/settings')).expect(200);
        expect(get1.body).toEqual(DEFAULT_SETTINGS);
        const next = { ...DEFAULT_SETTINGS, privacy: { requireJoinApproval: true } };
        await dev(request(app).put('/api/settings').send(next)).expect(204);
        const get2 = await dev(request(app).get('/api/settings')).expect(200);
        expect(get2.body.privacy.requireJoinApproval).toBe(true);
    });
    it('PUT settings validates shape', async () => {
        await dev(request(app).put('/api/settings').send({ nonsense: 1 })).expect(400);
    });
    it('GET /api/usage returns a window', async () => {
        const res = await dev(request(app).get('/api/usage?days=7')).expect(200);
        expect(Array.isArray(res.body)).toBe(true);
    });
    it('repo errors return generic 500 without internal detail', async () => {
        const { app: app2, repo: repo2 } = makeApp();
        repo2.getSettings = async () => { throw new Error('supabase getSettings: secret-internal-detail'); };
        const res = await dev(request(app2).get('/api/settings')).expect(500);
        expect(JSON.stringify(res.body)).not.toContain('secret-internal-detail');
    });
});
