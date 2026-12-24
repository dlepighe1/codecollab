import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo, SupabaseProfileRepo, createProfileRepo, DEFAULT_SETTINGS, type ProfileRepo } from '../services/profileRepo';

describe('StoreProfileRepo', () => {
    let store: InMemoryStore;
    let repo: ProfileRepo;
    beforeEach(() => { store = new InMemoryStore(); repo = new StoreProfileRepo(store); });

    it('upserts and reads a profile keyed by clerk id', async () => {
        await repo.upsertProfile({ userId: 'user_1', displayName: 'Ada' });
        const p = await repo.getProfile('user_1');
        expect(p).toMatchObject({ userId: 'user_1', displayName: 'Ada', plan: 'free' });
    });

    it('getPlan defaults to free for unknown users', async () => {
        expect(await repo.getPlan('nobody')).toBe('free');
    });

    it('getProfile returns null for unknown user', async () => {
        expect(await repo.getProfile('nobody')).toBeNull();
    });

    it('upsert with only avatar preserves existing displayName', async () => {
        await repo.upsertProfile({ userId: 'user_1', displayName: 'Ada' });
        await repo.upsertProfile({ userId: 'user_1', avatar: 'https://img/a.png' });
        const p = await repo.getProfile('user_1');
        expect(p).toMatchObject({ displayName: 'Ada', avatar: 'https://img/a.png' });
    });

    it('re-upsert never downgrades an existing pro plan', async () => {
        await repo.upsertProfile({ userId: 'user_1', displayName: 'Ada' });
        await store.hSet('profile:user_1', 'plan', 'pro');
        await repo.upsertProfile({ userId: 'user_1', displayName: 'Ada L.' });
        expect(await repo.getPlan('user_1')).toBe('pro');
    });

    it('saves and returns settings JSON round-trip', async () => {
        const s = {
            appearance: { appTheme: 'dark', editorTheme: 'one-dark', myCursorColor: '#3b82f6', participantColors: ['#ef4444', '#10b981', '#f59e0b'] },
            notifications: { notifyOnJoin: true },
            privacy: { requireJoinApproval: false },
        };
        await repo.putSettings('user_1', s);
        expect(await repo.getSettings('user_1')).toEqual(s);
    });

    it('returns defaults when stored settings JSON is corrupted', async () => {
        await store.hSet('settings:user_1', 'json', '{oops');
        expect(await repo.getSettings('user_1')).toEqual(DEFAULT_SETTINGS);
    });

    it('mutating a getSettings result does not affect later calls', async () => {
        const first = await repo.getSettings('user_1');
        first.appearance.appTheme = 'corrupted';
        first.appearance.participantColors.length = 0;
        expect(await repo.getSettings('user_1')).toEqual(DEFAULT_SETTINGS);
        expect(DEFAULT_SETTINGS.appearance.appTheme).toBe('Light');
        expect(DEFAULT_SETTINGS.appearance.participantColors.length).toBeGreaterThan(0);
    });

    it('accumulates usage per day and lists a window', async () => {
        await repo.incrementUsage('user_1', { runs: 1 });
        await repo.incrementUsage('user_1', { runs: 2, aiCalls: 1, activeMinutes: 5 });
        const rows = await repo.getUsage('user_1', 7);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ runs: 3, aiCalls: 1, activeMinutes: 5 });
    });
});

describe('createProfileRepo', () => {
    beforeEach(() => { vi.stubEnv('VITE_SUPABASE_URL', ''); vi.stubEnv('SUPABASE_SECRET_KEY', ''); });
    afterEach(() => vi.unstubAllEnvs());
    const savedUrl = process.env.SUPABASE_URL;
    const savedKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    afterEach(() => {
        if (savedUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = savedUrl;
        if (savedKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = savedKey;
    });

    it('returns StoreProfileRepo when Supabase env vars are unset', () => {
        delete process.env.SUPABASE_URL;
        delete process.env.SUPABASE_SERVICE_ROLE_KEY;
        expect(createProfileRepo(new InMemoryStore())).toBeInstanceOf(StoreProfileRepo);
    });

    it('returns SupabaseProfileRepo when Supabase env vars are set', () => {
        process.env.SUPABASE_URL = 'https://example.supabase.co';
        process.env.SUPABASE_SERVICE_ROLE_KEY = 'dummy-key';
        expect(createProfileRepo(new InMemoryStore())).toBeInstanceOf(SupabaseProfileRepo);
    });
});
