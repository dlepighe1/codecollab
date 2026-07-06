// Profile/settings/usage persistence: Store-backed driver (Redis/in-memory) or
// Supabase driver, chosen at startup — mirrors createExecutor()/createStore().
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Store } from './redis';
import { type Plan, isPlan } from '../lib/entitlements';
import { logger } from '../lib/logger';

export interface Profile { userId: string; displayName: string; avatar?: string; plan: Plan; }
export interface Settings {
    appearance: { appTheme: string; editorTheme: string; myCursorColor: string; participantColors: string[] };
    notifications: { notifyOnJoin: boolean };
    privacy: { requireJoinApproval: boolean };
}
export interface UsageRow { date: string; runs: number; aiCalls: number; activeMinutes: number; }
export type UsageDelta = Partial<Pick<UsageRow, 'runs' | 'aiCalls' | 'activeMinutes'>>;

export const DEFAULT_SETTINGS: Settings = {
    // 'Default' is a valid key in both the client DashboardTheme/THEME_STYLES
    // and WorkspaceTheme enums (src/types/index.ts).
    appearance: { appTheme: 'Default', editorTheme: 'Default', myCursorColor: '#3b82f6', participantColors: ['#ef4444', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#f97316'] },
    notifications: { notifyOnJoin: true },
    privacy: { requireJoinApproval: false },
};

export interface ProfileRepo {
    upsertProfile(p: { userId: string; displayName?: string; avatar?: string }): Promise<void>;
    getProfile(userId: string): Promise<Profile | null>;
    getPlan(userId: string): Promise<Plan>;
    getSettings(userId: string): Promise<Settings>;
    putSettings(userId: string, s: Settings): Promise<void>;
    incrementUsage(userId: string, delta: UsageDelta): Promise<void>;
    getUsage(userId: string, days: number): Promise<UsageRow[]>;
}

const today = () => new Date().toISOString().slice(0, 10);

export class StoreProfileRepo implements ProfileRepo {
    constructor(private store: Store) {}

    async upsertProfile(p: { userId: string; displayName?: string; avatar?: string }): Promise<void> {
        const key = `profile:${p.userId}`;
        const existing = await this.store.hGetAll(key);
        await this.store.hSet(key, {
            userId: p.userId,
            displayName: p.displayName ?? existing.displayName ?? '',
            avatar: p.avatar ?? existing.avatar ?? '',
            plan: isPlan(existing.plan) ? existing.plan : 'free',
        });
    }
    async getProfile(userId: string): Promise<Profile | null> {
        const h = await this.store.hGetAll(`profile:${userId}`);
        if (!h.userId) return null;
        return { userId: h.userId, displayName: h.displayName, avatar: h.avatar || undefined, plan: isPlan(h.plan) ? h.plan : 'free' };
    }
    async getPlan(userId: string): Promise<Plan> {
        const plan = await this.store.hGet(`profile:${userId}`, 'plan');
        return isPlan(plan) ? plan : 'free';
    }
    async getSettings(userId: string): Promise<Settings> {
        const raw = await this.store.hGet(`settings:${userId}`, 'json');
        if (!raw) return structuredClone(DEFAULT_SETTINGS);
        try { return JSON.parse(raw) as Settings; } catch { return structuredClone(DEFAULT_SETTINGS); }
    }
    async putSettings(userId: string, s: Settings): Promise<void> {
        await this.store.hSet(`settings:${userId}`, 'json', JSON.stringify(s));
    }
    async incrementUsage(userId: string, delta: UsageDelta): Promise<void> {
        const key = `usage:${userId}:${today()}`;
        // Atomic per-field increments — safe under concurrent requests.
        if (delta.runs) await this.store.hIncrBy(key, 'runs', delta.runs);
        if (delta.aiCalls) await this.store.hIncrBy(key, 'aiCalls', delta.aiCalls);
        if (delta.activeMinutes) await this.store.hIncrBy(key, 'activeMinutes', delta.activeMinutes);
        await this.store.expire(key, 40 * 24 * 60 * 60);
    }
    async getUsage(userId: string, days: number): Promise<UsageRow[]> {
        const dates = Array.from({ length: days }, (_, i) =>
            new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
        const hashes = await Promise.all(dates.map(d => this.store.hGetAll(`usage:${userId}:${d}`)));
        const rows: UsageRow[] = [];
        for (let i = 0; i < dates.length; i++) {
            const h = hashes[i];
            if (Object.keys(h).length) {
                rows.push({ date: dates[i], runs: Number(h.runs) || 0, aiCalls: Number(h.aiCalls) || 0, activeMinutes: Number(h.activeMinutes) || 0 });
            }
        }
        return rows;
    }
}

export class SupabaseProfileRepo implements ProfileRepo {
    private db: SupabaseClient;
    constructor(url: string, serviceRoleKey: string) {
        this.db = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
    }
    async upsertProfile(p: { userId: string; displayName?: string; avatar?: string }): Promise<void> {
        const { error } = await this.db.from('profiles').upsert(
            { clerk_user_id: p.userId, ...(p.displayName !== undefined && { display_name: p.displayName }), ...(p.avatar !== undefined && { avatar: p.avatar }) },
            { onConflict: 'clerk_user_id', ignoreDuplicates: false },
        );
        if (error) throw new Error(`supabase upsertProfile: ${error.message}`);
    }
    async getProfile(userId: string): Promise<Profile | null> {
        const { data, error } = await this.db.from('profiles').select('*').eq('clerk_user_id', userId).maybeSingle();
        if (error) throw new Error(`supabase getProfile: ${error.message}`);
        if (!data) return null;
        return { userId: data.clerk_user_id, displayName: data.display_name, avatar: data.avatar ?? undefined, plan: isPlan(data.plan) ? data.plan : 'free' };
    }
    async getPlan(userId: string): Promise<Plan> {
        return (await this.getProfile(userId))?.plan ?? 'free';
    }
    async getSettings(userId: string): Promise<Settings> {
        const { data, error } = await this.db.from('settings').select('*').eq('user_id', userId).maybeSingle();
        if (error) throw new Error(`supabase getSettings: ${error.message}`);
        if (!data) return structuredClone(DEFAULT_SETTINGS);
        return { appearance: data.appearance, notifications: data.notifications, privacy: data.privacy };
    }
    async putSettings(userId: string, s: Settings): Promise<void> {
        // settings.user_id FK-references profiles(clerk_user_id); a Clerk user
        // who never hit GET /api/profile has no profiles row, so self-heal it
        // here before the settings upsert can violate that FK.
        await this.upsertProfile({ userId });
        const { error } = await this.db.from('settings').upsert(
            { user_id: userId, appearance: s.appearance, notifications: s.notifications, privacy: s.privacy, updated_at: new Date().toISOString() });
        if (error) throw new Error(`supabase putSettings: ${error.message}`);
    }
    async incrementUsage(userId: string, delta: UsageDelta): Promise<void> {
        const { error } = await this.db.rpc('increment_usage', {
            p_user_id: userId, p_date: today(),
            p_runs: delta.runs ?? 0, p_ai_calls: delta.aiCalls ?? 0, p_active_minutes: delta.activeMinutes ?? 0,
        });
        if (error) throw new Error(`supabase incrementUsage: ${error.message}`);
    }
    async getUsage(userId: string, days: number): Promise<UsageRow[]> {
        // (days - 1) so the window is exactly the last `days` calendar days
        // including today — parity with StoreProfileRepo.getUsage.
        const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
        const { data, error } = await this.db.from('usage_daily').select('*').eq('user_id', userId).gte('date', since).order('date', { ascending: false });
        if (error) throw new Error(`supabase getUsage: ${error.message}`);
        return (data ?? []).map(r => ({ date: r.date, runs: r.runs, aiCalls: r.ai_calls, activeMinutes: r.active_minutes }));
    }
}

export function createProfileRepo(store: Store): ProfileRepo {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (url && key) {
        logger.info('using Supabase profile repo');
        return new SupabaseProfileRepo(url, key);
    }
    logger.info('using Store-backed profile repo (SUPABASE_URL not set)');
    return new StoreProfileRepo(store);
}
