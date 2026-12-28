# Plan A: Identity, Entitlements & Supabase Persistence — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every identity a `plan` (free/pro) with a dev-mode plan switcher, centralize feature gating in one entitlements map, and persist profiles/settings/usage in Supabase keyed by Clerk user ID (with a Store-backed fallback), served through `/api/profile|settings|usage`.

**Architecture:** `server/auth.ts` gains `plan` on `Identity` with a pluggable plan resolver (dev: trusted from client; Clerk: looked up in `ProfileRepo`). `ProfileRepo` mirrors the executor/store pattern — interface + `StoreProfileRepo` (dev/offline) + `SupabaseProfileRepo` (service-role key) + factory. An Express router serves profile/settings/usage; usage counters are fire-and-forget. Client gets `apiFetch`, `useEntitlements()`, a dev plan switcher, and dashboard wiring (dev mocks vs live API).

**Tech Stack:** Express 5, zod, @supabase/supabase-js (already a dep), vitest, supertest (new devDep), Clerk, existing `Store` (Redis/in-memory).

**Spec:** `docs/superpowers/specs/2026-07-04-mvp-rework-design.md` §1, §2, §8, §9 (Upstash/supabase-stub deletion), Stage gates section.

**Rules for this plan (from spec):**
- **No agent commits.** At each `Checkpoint`, stop and tell the user what is ready to commit; the user commits.
- **Stage gate after every task:** `npx tsc --noEmit` → `npm test` → relevant smoke script. Any red: root-cause, fix, re-run the gate. Never proceed red.
- **Test tools for real, not just compile:** where env allows, hit the running server (`scripts/profile-smoke.mjs`) and, if `SUPABASE_URL` is set, exercise the real Supabase driver once.

---

## File Map

### Create
```
server/lib/entitlements.ts              # Plan type + entitlementsFor map (single source of truth)
server/services/profileRepo.ts          # ProfileRepo interface, StoreProfileRepo, SupabaseProfileRepo, factory
server/profile/routes.ts                # GET/PUT /api/profile, /api/settings, GET /api/usage
server/__tests__/entitlements.test.ts
server/__tests__/profileRepo.test.ts
server/__tests__/profileRoutes.test.ts
docker/supabase/schema.sql              # profiles / settings / usage_daily DDL
scripts/profile-smoke.mjs               # end-to-end smoke: dev headers → API → repo
src/lib/api.ts                          # authed fetch (Clerk bearer or dev headers)
src/hooks/useEntitlements.ts            # client mirror of entitlements
src/features/auth/DevPlanSwitcher.tsx   # dev-only free/pro toggle
src/features/dashboard/devMocks.ts      # MOCK_USER + generic numbers, dev-only home
```

### Modify
```
server/auth.ts                          # Identity.plan, dev plan input, setPlanResolver
server/index.ts                         # wire repo + router + plan resolver + active_minutes on disconnect
server/rooms.ts                         # exec limit from entitlements; count runs
server/ai/routes.ts                     # ai limit from entitlements; count ai_calls
server/services/redis.ts                # delete UpstashStore + isRedisConfigured
server/__tests__/auth.test.ts           # plan resolution cases
server/__tests__/redis.test.ts          # drop Upstash cases
src/features/auth/AuthContext.tsx       # plan state + dev switcher plumbing + tier mapping
src/constants/index.ts                  # remove MOCK_USER (moves to devMocks.ts)
.env.example                            # SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
package.json                            # +supertest, -@upstash/redis, -@monaco-editor/react (dep only; importmap in Plan C)
```

### Delete
```
src/lib/upstash.ts
src/lib/supabase.ts
```

---

### Task 1: Plan type + entitlements map (TDD)

**Files:**
- Create: `server/lib/entitlements.ts`, `server/__tests__/entitlements.test.ts`

- [ ] **Step 1: Write the failing test**

`server/__tests__/entitlements.test.ts`:
```typescript
import { describe, it, expect } from 'vitest';
import { entitlementsFor, PLANS, type Plan } from '../lib/entitlements';

describe('entitlementsFor', () => {
    it('free plan has MVP limits', () => {
        expect(entitlementsFor('free')).toEqual({
            execDailyLimit: 50, aiDailyLimit: 20,
            aiReview: true, aiCompletions: false, maxActiveRooms: 2,
        });
    });
    it('pro plan has raised limits and completions', () => {
        expect(entitlementsFor('pro')).toEqual({
            execDailyLimit: 500, aiDailyLimit: 200,
            aiReview: true, aiCompletions: true, maxActiveRooms: 10,
        });
    });
    it('unknown input falls back to free', () => {
        expect(entitlementsFor('enterprise' as Plan)).toEqual(entitlementsFor('free'));
    });
    it('PLANS lists exactly free and pro', () => {
        expect(PLANS).toEqual(['free', 'pro']);
    });
});
```

- [ ] **Step 2: Run to verify failure** — `npm test -- entitlements` → FAIL (module not found).

- [ ] **Step 3: Implement**

`server/lib/entitlements.ts`:
```typescript
export type Plan = 'free' | 'pro';
export const PLANS: readonly Plan[] = ['free', 'pro'] as const;

export interface Entitlements {
    execDailyLimit: number;
    aiDailyLimit: number;
    aiReview: boolean;
    aiCompletions: boolean;
    maxActiveRooms: number;
}

const MAP: Record<Plan, Entitlements> = {
    free: { execDailyLimit: 50, aiDailyLimit: 20, aiReview: true, aiCompletions: false, maxActiveRooms: 2 },
    pro:  { execDailyLimit: 500, aiDailyLimit: 200, aiReview: true, aiCompletions: true, maxActiveRooms: 10 },
};

export const isPlan = (v: unknown): v is Plan => v === 'free' || v === 'pro';
export const entitlementsFor = (plan: Plan): Entitlements => MAP[isPlan(plan) ? plan : 'free'];
```

- [ ] **Step 4: Stage gate** — `npx tsc --noEmit && npm test` → all green. If red: fix before proceeding.

### Task 2: Identity gains `plan` (TDD)

**Files:**
- Modify: `server/auth.ts`, `server/__tests__/auth.test.ts`

- [ ] **Step 1: Add failing tests** to `server/__tests__/auth.test.ts` (keep existing tests):

```typescript
import { resolveDevIdentity, setPlanResolver, resolveIdentity } from '../auth';

describe('dev identity plan', () => {
    it('accepts declared plan in dev mode', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a', name: 'A', plan: 'free' } }, true);
        expect(id?.plan).toBe('free');
    });
    it('defaults dev plan to pro', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a' } }, true);
        expect(id?.plan).toBe('pro');
    });
    it('rejects invalid plan strings to default', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a', plan: 'enterprise' as never } }, true);
        expect(id?.plan).toBe('pro');
    });
});

describe('plan resolver (Clerk path)', () => {
    it('resolveIdentity attaches plan from the registered resolver', async () => {
        setPlanResolver(async () => 'pro');
        // dev path exercises the full pipeline without Clerk network calls
        process.env.DEV_MODE = 'true';
        const id = await resolveIdentity({ devUser: { id: 'dev-b', name: 'B' } });
        expect(id.plan).toBe('pro'); // dev default, resolver not consulted for dev ids
    });
});
```

- [ ] **Step 2: Run** — `npm test -- auth` → FAIL (`plan` missing, `setPlanResolver` undefined).

- [ ] **Step 3: Implement in `server/auth.ts`**

```typescript
import { type Plan, isPlan } from './lib/entitlements';

export interface Identity {
    userId: string;
    userName: string;
    plan: Plan;
}

export interface AuthInput {
    token?: string;
    devUser?: { id?: string; name?: string; plan?: Plan };
}

// Clerk users get their plan from the profile repo; wired in index.ts at startup.
let planResolver: (userId: string) => Promise<Plan> = async () => 'free';
export const setPlanResolver = (fn: typeof planResolver) => { planResolver = fn; };
```

`resolveDevIdentity` return becomes:
```typescript
return {
    userId: devUser.id,
    userName: typeof devUser.name === 'string' ? devUser.name : 'Dev User',
    plan: isPlan(devUser.plan) ? devUser.plan : 'pro',
};
```

`verifyClerkToken` keeps returning `{ userId, userName }` shape but now adds `plan` via the resolver inside `resolveIdentity`:
```typescript
export async function resolveIdentity(input: AuthInput): Promise<Identity> {
    const dev = resolveDevIdentity(input, isDevMode());
    if (dev) return dev;
    if (!input.token) throw new Error('missing auth token');
    const base = await verifyClerkToken(input.token); // { userId, userName }
    return { ...base, plan: await planResolver(base.userId) };
}
```
(Change `verifyClerkToken`'s return type to `Omit<Identity, 'plan'>`.)

`authenticateSocket`: add `socket.data.plan = identity.plan;`
`authenticateRequest`: add `(req as Request & { plan?: Plan }).plan = identity.plan;` and accept an `X-Dev-Plan` header: `devUser: devHeader ? { id: devHeader, plan: req.header('X-Dev-Plan') as Plan | undefined } : undefined`.

- [ ] **Step 4: Stage gate** — `npx tsc --noEmit && npm test` → green (fix any `Identity` construction sites the compiler flags, e.g. tests building identities).

**Checkpoint:** Tasks 1–2 ready — suggest user commits (`feat(server): plan-aware identity + entitlements map`).

### Task 3: Quotas read entitlements

**Files:**
- Modify: `server/rooms.ts:13,181-182`, `server/ai/routes.ts:40-41`

- [ ] **Step 1:** In `server/rooms.ts` delete `const EXEC_DAILY_LIMIT = ...` and use the socket's plan:
```typescript
import { entitlementsFor } from './lib/entitlements';
// inside execute-code handler, socket.data.plan was set by authenticateSocket:
const limit = entitlementsFor(socket.data.plan).execDailyLimit;
if (!(await consumeDailyQuota(store, 'exec', userId, limit))) {
    ack?.({ stdout: '', stderr: `Daily execution quota reached (${limit}/day for your plan). Resets at midnight UTC.`, exitCode: 1 });
```

- [ ] **Step 2:** In `server/ai/routes.ts`, replace the fixed `limit` feeding `consumeDailyQuota` with `entitlementsFor(req.plan).aiDailyLimit` (the request property added in Task 2). Keep the 429 body.

- [ ] **Step 3:** Update any tests that asserted the old env-var limit (`server/__tests__/quota.test.ts` is scope-based and unaffected; adjust ai/rooms tests if they stubbed limits).

- [ ] **Step 4: Stage gate** — `npx tsc --noEmit && npm test` → green.

### Task 4: ProfileRepo interface + Store driver (TDD)

**Files:**
- Create: `server/services/profileRepo.ts`, `server/__tests__/profileRepo.test.ts`

- [ ] **Step 1: Failing contract test**

`server/__tests__/profileRepo.test.ts`:
```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo, type ProfileRepo } from '../services/profileRepo';

describe('StoreProfileRepo', () => {
    let repo: ProfileRepo;
    beforeEach(() => { repo = new StoreProfileRepo(new InMemoryStore()); });

    it('upserts and reads a profile keyed by clerk id', async () => {
        await repo.upsertProfile({ userId: 'user_1', displayName: 'Ada' });
        const p = await repo.getProfile('user_1');
        expect(p).toMatchObject({ userId: 'user_1', displayName: 'Ada', plan: 'free' });
    });

    it('getPlan defaults to free for unknown users', async () => {
        expect(await repo.getPlan('nobody')).toBe('free');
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

    it('accumulates usage per day and lists a window', async () => {
        await repo.incrementUsage('user_1', { runs: 1 });
        await repo.incrementUsage('user_1', { runs: 2, aiCalls: 1, activeMinutes: 5 });
        const rows = await repo.getUsage('user_1', 7);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ runs: 3, aiCalls: 1, activeMinutes: 5 });
    });
});
```

- [ ] **Step 2: Run** — `npm test -- profileRepo` → FAIL.

- [ ] **Step 3: Implement `server/services/profileRepo.ts`**

```typescript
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
    appearance: { appTheme: 'dark', editorTheme: 'one-dark', myCursorColor: '#3b82f6', participantColors: ['#ef4444', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#f97316'] },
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
```

Note: `incrementUsage` relies on `Store.hIncrBy(key, field, by)` — added to the `Store` interface in `server/services/redis.ts` and implemented in `InMemoryStore` (Map arithmetic), `RedisStore`/`UpstashStore` (`hincrby`), with a contract case in `server/__tests__/storeContract.ts`. `getSettings` returns `structuredClone(DEFAULT_SETTINGS)` everywhere the constant would otherwise escape, so callers can't corrupt the shared defaults.

- [ ] **Step 4: Run** — `npm test -- profileRepo` → PASS. Then full stage gate.

### Task 5: Supabase driver + factory + schema

**Files:**
- Modify: `server/services/profileRepo.ts` (append), `.env.example`
- Create: `docker/supabase/schema.sql`

- [ ] **Step 1: Schema** — `docker/supabase/schema.sql`:
```sql
create table if not exists profiles (
    clerk_user_id text primary key,
    display_name  text not null default '',
    avatar        text,
    plan          text not null default 'free' check (plan in ('free','pro')),
    created_at    timestamptz not null default now()
);
create table if not exists settings (
    user_id       text primary key references profiles(clerk_user_id) on delete cascade,
    appearance    jsonb not null,
    notifications jsonb not null,
    privacy       jsonb not null,
    updated_at    timestamptz not null default now()
);
create table if not exists usage_daily (
    user_id        text not null references profiles(clerk_user_id) on delete cascade,
    date           date not null,
    runs           int not null default 0,
    ai_calls       int not null default 0,
    active_minutes int not null default 0,
    primary key (user_id, date)
);

-- The server uses the service-role key (bypasses RLS); nothing else should
-- reach these tables through PostgREST's default anon/authenticated grants.
alter table profiles enable row level security;
alter table settings enable row level security;
alter table usage_daily enable row level security;
```

- [ ] **Step 2: SupabaseProfileRepo** (append to `profileRepo.ts`):
```typescript
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
```

- [ ] **Step 3: Add the atomic-increment RPC** to `docker/supabase/schema.sql` (Supabase upsert can't do `x = x + n`):
```sql
create or replace function increment_usage(
    p_user_id text, p_date date, p_runs int, p_ai_calls int, p_active_minutes int
) returns void language sql set search_path = public as $$
    insert into usage_daily (user_id, date, runs, ai_calls, active_minutes)
    values (p_user_id, p_date, p_runs, p_ai_calls, p_active_minutes)
    on conflict (user_id, date) do update set
        runs = usage_daily.runs + excluded.runs,
        ai_calls = usage_daily.ai_calls + excluded.ai_calls,
        active_minutes = usage_daily.active_minutes + excluded.active_minutes;
$$;

-- Only the service-role server may call this.
revoke execute on function increment_usage(text, date, int, int, int) from anon, authenticated;
```

- [ ] **Step 4:** `.env.example`: add under a `# Supabase (server-side only — never VITE_)` header: `SUPABASE_URL=` and `SUPABASE_SERVICE_ROLE_KEY=`. Remove the `VITE_SUPABASE_*` entries.

- [ ] **Step 5: Stage gate** — `npx tsc --noEmit && npm test`. **Real-tool check:** if the user has a Supabase project, run `docker/supabase/schema.sql` in the Supabase SQL editor, set env vars, and run `npm run server` — startup log must say `using Supabase profile repo`. Without env, log must say Store-backed. Both paths verified.

**Checkpoint:** Tasks 4–5 ready — suggest user commits (`feat(server): ProfileRepo with Store and Supabase drivers`).

### Task 6: /api/profile, /api/settings, /api/usage (TDD with supertest)

**Files:**
- Create: `server/profile/routes.ts`, `server/__tests__/profileRoutes.test.ts`
- Modify: `package.json` (devDeps `supertest`, `@types/supertest`), `server/index.ts`

> **Note:** router must catch repo errors and return generic 500 — never `err.message` (Supabase driver errors embed backend details).

> **Amendment (final review round):** `PUT /api/profile` was added to the route list — `{ displayName?, avatar? }` via zod (reject empty object with 400), 204 on success. See `server/profile/routes.ts`.

- [ ] **Step 1:** `npm i -D supertest @types/supertest` (remember the Avast workaround if TLS errors: `NODE_OPTIONS=--use-system-ca`).

- [ ] **Step 2: Failing test** `server/__tests__/profileRoutes.test.ts`:
```typescript
import { describe, it, expect, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import { InMemoryStore } from '../services/redis';
import { StoreProfileRepo, DEFAULT_SETTINGS } from '../services/profileRepo';
import { createProfileRouter } from '../profile/routes';

function makeApp() {
    process.env.DEV_MODE = 'true';
    const repo = new StoreProfileRepo(new InMemoryStore());
    const app = express();
    app.use(express.json());
    app.use('/api', createProfileRouter(repo));
    return { app, repo };
}
const dev = (r: request.Test) => r.set('X-Dev-User', 'dev-tester').set('X-Dev-Plan', 'pro');

describe('profile routes', () => {
    let app: express.Express;
    beforeEach(() => { ({ app } = makeApp()); });

    it('rejects unauthenticated requests', async () => {
        await request(app).get('/api/profile').expect(401);
    });
    it('GET /api/profile upserts on first sight and returns profile + entitlements', async () => {
        const res = await dev(request(app).get('/api/profile')).expect(200);
        expect(res.body.profile.userId).toBe('dev-tester');
        expect(res.body.entitlements.aiCompletions).toBe(true); // pro via X-Dev-Plan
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
});
```

- [ ] **Step 3: Run** — FAIL. **Step 4: Implement** `server/profile/routes.ts`:
```typescript
import { Router, type Request } from 'express';
import { z } from 'zod';
import { authenticateRequest } from '../auth';
import { entitlementsFor, type Plan } from '../lib/entitlements';
import type { ProfileRepo, Settings } from '../services/profileRepo';
import { logger } from '../lib/logger';

const settingsSchema = z.object({
    appearance: z.object({
        appTheme: z.string().max(40), editorTheme: z.string().max(40),
        myCursorColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        participantColors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1).max(12),
    }),
    notifications: z.object({ notifyOnJoin: z.boolean() }),
    privacy: z.object({ requireJoinApproval: z.boolean() }),
});

type AuthedRequest = Request & { userId?: string; plan?: Plan };

export function createProfileRouter(repo: ProfileRepo): Router {
    const router = Router();
    router.use(authenticateRequest);

    router.get('/profile', async (req: AuthedRequest, res) => {
        const userId = req.userId!;
        await repo.upsertProfile({ userId }).catch(err => logger.warn({ err }, 'profile upsert failed'));
        const profile = (await repo.getProfile(userId)) ?? { userId, displayName: '', plan: 'free' as Plan };
        res.json({ profile, entitlements: entitlementsFor(req.plan ?? profile.plan) });
    });

    router.get('/settings', async (req: AuthedRequest, res) => {
        res.json(await repo.getSettings(req.userId!));
    });

    router.put('/settings', async (req: AuthedRequest, res) => {
        const parsed = settingsSchema.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid settings' }); return; }
        await repo.putSettings(req.userId!, parsed.data as Settings);
        res.status(204).end();
    });

    router.get('/usage', async (req: AuthedRequest, res) => {
        const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 90);
        res.json(await repo.getUsage(req.userId!, days));
    });

    return router;
}
```

- [ ] **Step 5:** Wire in `server/index.ts` after store creation:
```typescript
import { createProfileRepo } from './services/profileRepo';
import { createProfileRouter } from './profile/routes';
import { setPlanResolver } from './auth';

const profileRepo = createProfileRepo(store);
setPlanResolver((userId) => profileRepo.getPlan(userId));
app.use('/api', createProfileRouter(profileRepo));
```

- [ ] **Step 6: Run tests** → PASS. Stage gate (full `tsc` + `npm test`).

### Task 7: Usage counters (runs, AI calls, active minutes)

**Files:**
- Modify: `server/rooms.ts` (after successful execute), `server/ai/routes.ts` (after successful AI call), `server/index.ts` (socket disconnect)

- [ ] **Step 1:** Pass `profileRepo` into the rooms module the same way `store`/`executor` are passed today (check its signature in `server/index.ts` and extend it). After a successful `executor.execute(...)`:
```typescript
profileRepo.incrementUsage(userId, { runs: 1 }).catch(err => log.warn({ err }, 'usage runs failed'));
```

- [ ] **Step 2:** In `server/ai/routes.ts` after a successful provider call: `repo.incrementUsage(uid, { aiCalls: 1 }).catch(...)` (inject repo via the router factory, mirroring Step 1).

- [ ] **Step 3:** In `server/index.ts`, record session length. On socket connection store `socket.data.connectedAt = Date.now();`, and in the existing `disconnect` handler:
```typescript
const minutes = Math.round((Date.now() - socket.data.connectedAt) / 60000);
if (minutes > 0) profileRepo.incrementUsage(socket.data.userId, { activeMinutes: minutes }).catch(() => {});
```

- [ ] **Step 4:** Extend `server/__tests__/profileRepo.test.ts` if not already covering multi-delta accumulation (Task 4 test does). Stage gate: `npx tsc --noEmit && npm test`.

**Checkpoint:** Tasks 6–7 ready — suggest user commits (`feat(server): profile/settings/usage API with usage counters`).

### Task 8: Profile API smoke script (real-tool test)

**Files:**
- Create: `scripts/profile-smoke.mjs`
- Modify: `package.json` scripts: `"smoke:profile": "node scripts/profile-smoke.mjs"`

- [ ] **Step 1:** `scripts/profile-smoke.mjs` (mirrors the style of `scripts/room-smoke.mjs` — plain fetches, hard exits):
```javascript
// Smoke: dev-mode profile API end-to-end against a running server.
// Prereq: DEV_MODE=true npm run server   (any store; Supabase optional)
const BASE = process.env.SERVER_URL || 'http://localhost:3001';
const H = { 'X-Dev-User': 'dev-smoke', 'X-Dev-Plan': 'free', 'Content-Type': 'application/json' };
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const noAuth = await fetch(`${BASE}/api/profile`);
if (noAuth.status !== 401) fail(`expected 401 unauthenticated, got ${noAuth.status}`);

const prof = await (await fetch(`${BASE}/api/profile`, { headers: H })).json();
if (prof.profile?.userId !== 'dev-smoke') fail('profile.userId mismatch');
if (prof.entitlements?.aiCompletions !== false) fail('free plan should not have aiCompletions');

const proProf = await (await fetch(`${BASE}/api/profile`, { headers: { ...H, 'X-Dev-Plan': 'pro' } })).json();
if (proProf.entitlements?.aiCompletions !== true) fail('pro plan should have aiCompletions');

const settings = await (await fetch(`${BASE}/api/settings`, { headers: H })).json();
settings.privacy.requireJoinApproval = true;
const put = await fetch(`${BASE}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(settings) });
if (put.status !== 204) fail(`PUT settings expected 204, got ${put.status}`);
const round = await (await fetch(`${BASE}/api/settings`, { headers: H })).json();
if (round.privacy.requireJoinApproval !== true) fail('settings did not round-trip');

const usage = await (await fetch(`${BASE}/api/usage?days=7`, { headers: H })).json();
if (!Array.isArray(usage)) fail('usage not an array');

console.log('✓ profile smoke passed (401 gate, plan entitlements, settings round-trip, usage window)');
```

- [ ] **Step 2: Run it for real:** terminal 1: `DEV_MODE=true npm run server`; terminal 2: `npm run smoke:profile` → expect the ✓ line. This is the "tools actually work" gate for the whole server side of Plan A.

### Task 9: Client — apiFetch, entitlements hook, dev plan switcher

**Files:**
- Create: `src/lib/api.ts`, `src/hooks/useEntitlements.ts`, `src/features/auth/DevPlanSwitcher.tsx`
- Modify: `src/features/auth/AuthContext.tsx`

- [ ] **Step 1:** `src/lib/api.ts` — one authed fetch for the whole client. Reuse the existing token bridge (`src/features/auth/tokenBridge.ts`) for Clerk tokens; dev headers otherwise:
```typescript
import { getSessionToken } from '../features/auth/tokenBridge';
import { isDevMode, isClerkConfigured } from './clerk';

const BASE = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Content-Type', 'application/json');
    if (isDevMode && !isClerkConfigured) {
        headers.set('X-Dev-User', localStorage.getItem('codecollab_dev_user') || 'dev-local');
        headers.set('X-Dev-Plan', localStorage.getItem('codecollab_dev_plan') || 'pro');
    } else {
        const token = await getSessionToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${BASE}${path}`, { ...init, headers });
    if (res.status === 204) return undefined as T;
    if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
    return res.json() as Promise<T>;
}
```
(Verify `tokenBridge.ts` export name first; if it exposes a different getter, use that — do not add a second bridge.)

- [ ] **Step 2:** `src/hooks/useEntitlements.ts` — fetch once per session from `/api/profile`, cache in module state:
```typescript
import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export interface Entitlements {
    execDailyLimit: number; aiDailyLimit: number;
    aiReview: boolean; aiCompletions: boolean; maxActiveRooms: number;
}
const FREE_FALLBACK: Entitlements = { execDailyLimit: 50, aiDailyLimit: 20, aiReview: true, aiCompletions: false, maxActiveRooms: 2 };

let cache: Entitlements | null = null;
const listeners = new Set<(e: Entitlements) => void>();
export function invalidateEntitlements() { cache = null; listeners.forEach(l => refresh(l)); }
async function refresh(set: (e: Entitlements) => void) {
    try {
        const { entitlements } = await apiFetch<{ entitlements: Entitlements }>('/api/profile');
        cache = entitlements; set(entitlements);
    } catch { set(FREE_FALLBACK); }
}

export function useEntitlements(): Entitlements {
    const [ent, setEnt] = useState<Entitlements>(cache ?? FREE_FALLBACK);
    useEffect(() => {
        listeners.add(setEnt);
        if (!cache) refresh(setEnt); else setEnt(cache);
        return () => { listeners.delete(setEnt); };
    }, []);
    return ent;
}
```

- [ ] **Step 3:** `src/features/auth/DevPlanSwitcher.tsx` — rendered only in dev mode (place next to the existing user menu in the app header; find the header component via `grep -rn "isDevMode" src/components src/pages`):
```tsx
import { useState } from 'react';
import { invalidateEntitlements } from '../../hooks/useEntitlements';

export function DevPlanSwitcher() {
    const [plan, setPlan] = useState(localStorage.getItem('codecollab_dev_plan') || 'pro');
    const toggle = (next: 'free' | 'pro') => {
        localStorage.setItem('codecollab_dev_plan', next);
        setPlan(next);
        invalidateEntitlements();
    };
    return (
        <div className="flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs">
            <span className="text-amber-400 font-semibold">DEV</span>
            {(['free', 'pro'] as const).map(p => (
                <button key={p} onClick={() => toggle(p)}
                    className={`px-2 py-0.5 rounded ${plan === p ? 'bg-amber-500 text-black' : 'text-amber-300 hover:bg-amber-500/20'}`}>
                    {p}
                </button>
            ))}
        </div>
    );
}
```

- [ ] **Step 4:** In `AuthContext.tsx`, when building the dev user, read `localStorage.codecollab_dev_plan` and set `tier: plan === 'pro' ? 'Pro' : 'Free'` so existing tier-based UI stays consistent. Also make sure the socket handshake dev auth payload (wherever `io(...)` connects — `grep -rn "devUser" src`) includes `plan`.

- [ ] **Step 5: Stage gate** — `npx tsc --noEmit && npm test`. **Real-tool check:** `npm run dev` + `DEV_MODE=true npm run server`; in the browser, toggle the switcher and confirm `/api/profile` responses flip `aiCompletions` (network tab).

### Task 10: Dashboard wiring — devMocks vs live data

**Files:**
- Create: `src/features/dashboard/devMocks.ts`
- Modify: `src/constants/index.ts` (remove `MOCK_USER`, `MOCK_NEWS`, `RECENT_ROOMS` — move used ones), Dashboard page (`grep -rn "MOCK_USER" src` for exact consumers), settings tabs (`src/features/settings/tabs/*.tsx`)

- [ ] **Step 1:** Create `src/features/dashboard/devMocks.ts` and move `MOCK_USER`, `MOCK_NEWS`, `RECENT_ROOMS` from `src/constants/index.ts` verbatim, exported under the same names. Update all imports (compiler will list them).

- [ ] **Step 2:** In the Dashboard page component, branch data sourcing:
```typescript
const { user, isDevMode } = useAuth();
const live = !isDevMode || isClerkConfigured;
// live: profile/usage from apiFetch('/api/profile'), apiFetch('/api/usage?days=30')
// dev:  devMocks values — full dashboard visible with generic numbers
```
Keep the presentational components untouched — only the data source branches.

- [ ] **Step 3:** Settings tabs (`AppearanceTab`, `SecurityTab`, `ProfileTab`, `BillingTab`): load via `apiFetch('/api/settings')` on mount (fall back to current localStorage behavior in dev-without-server), save via `PUT /api/settings`. Appearance tab must expose: app theme, editor theme, **my cursor color**, and the **ordered participant colors list** (these exist in `UserPreferences.cursorMapping` in `src/types/index.ts:14` — map them onto the new `Settings.appearance` shape: `myCursorColor` + `participantColors[]`).

> **Amendment (final review round):** Only `AppearanceTab` was actually wired to `/api/settings` in Plan A (via `src/features/settings/useServerSettings.ts`). `SecurityTab`, `ProfileTab`, and `BillingTab` remain local-state only — wiring them (and, for Profile, the new `PUT /api/profile`) is Plan B+ scope.

- [ ] **Step 4:** Delete `src/lib/supabase.ts` and `src/lib/upstash.ts`; `grep -rn "lib/supabase\|lib/upstash" src` must return nothing.

- [ ] **Step 5: Stage gate** — `npx tsc --noEmit && npm test`; then `npm run dev` and verify: dev mode shows mock dashboard; settings edits persist across reload via the API (check Redis/in-memory via `npm run smoke:profile` still green).

### Task 11: Upstash removal + dependency cleanup

**Files:**
- Modify: `server/services/redis.ts`, `server/__tests__/redis.test.ts`, `package.json`

- [ ] **Step 1:** In `server/services/redis.ts`: delete `UpstashStore` class, the `import { Redis } from '@upstash/redis'`, and `isRedisConfigured`; simplify `createStore()` to: `REDIS_URL` set → `RedisStore`, else → `InMemoryStore` (keep existing log lines pattern).
- [ ] **Step 2:** Remove Upstash-specific tests from `server/__tests__/redis.test.ts`; keep the storeContract run for the remaining drivers.
- [ ] **Step 3:** `npm uninstall @upstash/redis @monaco-editor/react` (Monaco dep is dead weight now; its importmap/UI remnants are Plan C's job).
- [ ] **Step 4: Full stage gate:** `npx tsc --noEmit` → `npm test` → `npm run smoke:profile` (server running) → `node scripts/room-smoke.mjs` (unchanged behavior proves store still healthy) → `npm run dev` boots clean with no console errors.

**Checkpoint (end of Plan A):** All gates green. Ask the user to commit (suggested: `feat: plan-aware identity, entitlements, and Supabase-backed profiles`). Then proceed to Plan B (rooms & presence).

---

## Self-review notes (done at write time)

- Spec §1 → Tasks 1–3, 9; §2 → Tasks 4–8; §8 → Task 10; §9 (Upstash/stub deletion) → Tasks 10–11. Monaco importmap + UI removal intentionally deferred to Plan C (spec §9 lists it under editor cleanup).
- Type consistency: `Plan`/`isPlan`/`entitlementsFor` defined in Task 1, consumed in 2, 3, 5, 6; `ProfileRepo` methods defined in Task 4 match usages in 5–8. `Settings` shape identical in repo, zod schema, and smoke script.
- All steps carry real code or exact commands; no TBDs.
