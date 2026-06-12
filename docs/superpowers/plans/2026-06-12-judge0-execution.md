# Phase 2: Judge0 Execution + Docker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Piston with Judge0 behind a `CodeExecutor` abstraction (cloud/self-host/mock selected by env), add per-user daily execution quotas, and ship a Docker Compose stack for self-hosted Judge0.

**Architecture:** `server/services/executor.ts` defines the interface + mock + factory; `server/services/judge0.ts` implements the Judge0 driver with pure, unit-tested response normalization. The executor is created once in `index.ts` and injected into `registerRoomHandlers`. Quotas live in Redis via two new `Store` methods (`incr`, `expire`).

**Tech Stack:** Node fetch + AbortController, vitest (`vi.stubGlobal` for fetch), Judge0 CE 1.13.1 compose stack.

**Spec:** `docs/superpowers/specs/2026-06-12-judge0-execution-design.md`

---

## File structure

| File | Responsibility |
|---|---|
| `server/services/executor.ts` (new) | `CodeExecutor`/`ExecResult` types, `MockExecutor`, `createExecutor()` factory |
| `server/services/judge0.ts` (new) | `Judge0Executor`, `languageIdFor`, `normalizeJudge0Response` |
| `server/lib/quota.ts` (new) | `consumeDailyQuota(store, userId, limit)` |
| `server/services/redis.ts` (modify) | add `incr`/`expire` to `Store` + both implementations |
| `server/rooms.ts` (modify) | executor injection, quota check in `execute-code` |
| `server/index.ts` (modify) | create executor, pass to handlers |
| `server/services/piston.ts` (delete) | replaced by Judge0 |
| `src/constants/languages.ts` + `src/features/workspace/WorkspaceLayout.tsx` (modify) | `piston` → `runtime` rename, `cleanRuntimeOutput` |
| `docker/judge0/docker-compose.yml` + `judge0.conf.example` (new) | self-hosted Judge0 CE stack |
| `.env.example` (modify) | executor env vars |

Tests: `server/__tests__/quota.test.ts`, `server/__tests__/judge0.test.ts`, `server/__tests__/executor.test.ts`, plus `incr/expire` cases in `server/__tests__/redis.test.ts`.

---

### Task 1: Store `incr`/`expire` (TDD)

**Files:** Modify `server/services/redis.ts`, `server/__tests__/redis.test.ts`

- [ ] **Step 1: Add failing tests** to `server/__tests__/redis.test.ts`:

```ts
    it('incr counts up from zero', async () => {
        const s = make();
        expect(await s.incr('counter')).toBe(1);
        expect(await s.incr('counter')).toBe(2);
    });

    it('expire is accepted (no-op semantics acceptable in memory)', async () => {
        const s = make();
        await s.incr('counter');
        await expect(s.expire('counter', 60)).resolves.toBeDefined();
    });
```

- [ ] **Step 2: Run** `npx vitest run server/__tests__/redis.test.ts` — expect FAIL (`incr` not a function)

- [ ] **Step 3: Implement.** Add to the `Store` interface:

```ts
    incr(key: string): Promise<number>;
    expire(key: string, seconds: number): Promise<number>;
```

`InMemoryStore` (uses the existing `strings` map; in-memory expiry is a timestamp check on read — good enough for dev):

```ts
    private expiries: Map<string, number> = new Map();

    private isExpired(key: string): boolean {
        const exp = this.expiries.get(key);
        if (exp !== undefined && Date.now() > exp) {
            this.strings.delete(key);
            this.expiries.delete(key);
            return true;
        }
        return false;
    }

    async incr(key: string): Promise<number> {
        this.isExpired(key);
        const next = (Number(this.strings.get(key)) || 0) + 1;
        this.strings.set(key, String(next));
        return next;
    }

    async expire(key: string, seconds: number): Promise<number> {
        this.expiries.set(key, Date.now() + seconds * 1000);
        return 1;
    }
```

`UpstashStore`:

```ts
    async incr(key: string): Promise<number> { return this.redis.incr(key); }
    async expire(key: string, seconds: number): Promise<number> { return this.redis.expire(key, seconds); }
```

- [ ] **Step 4: Run** the redis tests — expect PASS. **Step 5: Commit** `feat(server): add incr/expire to Store`

---

### Task 2: Daily quota (TDD)

**Files:** Create `server/lib/quota.ts`, `server/__tests__/quota.test.ts`

- [ ] **Step 1: Failing test:**

```ts
import { describe, it, expect } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { consumeDailyQuota, quotaKey } from '../lib/quota';

describe('consumeDailyQuota', () => {
    it('allows runs under the limit and rejects past it', async () => {
        const store = new InMemoryStore();
        for (let i = 0; i < 3; i++) {
            expect(await consumeDailyQuota(store, 'u1', 3)).toBe(true);
        }
        expect(await consumeDailyQuota(store, 'u1', 3)).toBe(false);
    });

    it('tracks users independently', async () => {
        const store = new InMemoryStore();
        expect(await consumeDailyQuota(store, 'a', 1)).toBe(true);
        expect(await consumeDailyQuota(store, 'a', 1)).toBe(false);
        expect(await consumeDailyQuota(store, 'b', 1)).toBe(true);
    });

    it('keys include the current UTC date', () => {
        expect(quotaKey('u1')).toMatch(/^quota:exec:u1:\d{4}-\d{2}-\d{2}$/);
    });
});
```

- [ ] **Step 2: Run → FAIL.** **Step 3: Implement `server/lib/quota.ts`:**

```ts
import type { Store } from '../services/redis';
import { logger } from './logger';

export const quotaKey = (userId: string): string =>
    `quota:exec:${userId}:${new Date().toISOString().slice(0, 10)}`;

// Returns true if the user still has quota; consumes one unit.
// Fails open: a store error must not take down code execution.
export async function consumeDailyQuota(store: Store, userId: string, limit: number): Promise<boolean> {
    try {
        const key = quotaKey(userId);
        const count = await store.incr(key);
        if (count === 1) await store.expire(key, 26 * 60 * 60); // outlive the UTC day
        return count <= limit;
    } catch (err) {
        logger.error({ err, userId }, 'quota check failed — allowing run');
        return true;
    }
}
```

- [ ] **Step 4: Run → PASS.** **Step 5: Commit** `feat(server): per-user daily execution quota`

---

### Task 3: Judge0 driver (TDD)

**Files:** Create `server/services/judge0.ts`, `server/__tests__/judge0.test.ts`

- [ ] **Step 1: Failing tests:**

```ts
import { describe, it, expect, vi, afterEach } from 'vitest';
import { languageIdFor, normalizeJudge0Response, Judge0Executor } from '../services/judge0';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('languageIdFor', () => {
    it('maps known languages including the c++ alias', () => {
        expect(languageIdFor('javascript')).toBe(63);
        expect(languageIdFor('typescript')).toBe(74);
        expect(languageIdFor('python')).toBe(71);
        expect(languageIdFor('java')).toBe(62);
        expect(languageIdFor('c++')).toBe(54);
        expect(languageIdFor('cpp')).toBe(54);
        expect(languageIdFor('go')).toBe(60);
    });
    it('returns null for unknown languages', () => {
        expect(languageIdFor('brainfuck')).toBeNull();
    });
});

describe('normalizeJudge0Response', () => {
    it('decodes accepted runs to exit 0', () => {
        const r = normalizeJudge0Response({ stdout: b64('hi\n'), stderr: null, compile_output: null, status: { id: 3, description: 'Accepted' } });
        expect(r).toEqual({ stdout: 'hi\n', stderr: '', exitCode: 0 });
    });
    it('surfaces compile errors with exit 1', () => {
        const r = normalizeJudge0Response({ stdout: null, stderr: null, compile_output: b64('main.cpp: error'), status: { id: 6, description: 'Compilation Error' } });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toContain('main.cpp: error');
    });
    it('uses the status description when no stderr (e.g. TLE)', () => {
        const r = normalizeJudge0Response({ stdout: null, stderr: null, compile_output: null, status: { id: 5, description: 'Time Limit Exceeded' } });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toBe('Time Limit Exceeded');
    });
});

describe('Judge0Executor', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('posts a base64 submission and returns the normalized result', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ stdout: b64('42\n'), stderr: null, compile_output: null, status: { id: 3, description: 'Accepted' } }),
        });
        vi.stubGlobal('fetch', fetchMock);
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test', apiKey: 'k', authHeader: 'X-Auth-Token' });
        const result = await ex.execute({ language: 'python', code: 'print(42)' });
        expect(result).toEqual({ stdout: '42\n', stderr: '', exitCode: 0 });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('http://j0.test/submissions?base64_encoded=true&wait=true');
        expect(init.headers['X-Auth-Token']).toBe('k');
        expect(JSON.parse(init.body).language_id).toBe(71);
    });

    it('rejects unsupported languages without calling the API', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test' });
        const result = await ex.execute({ language: 'brainfuck', code: 'x' });
        expect(result.stderr).toContain('Unsupported language');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns a friendly error on HTTP failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test' });
        const result = await ex.execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Execution service');
    });
});
```

- [ ] **Step 2: Run → FAIL.** **Step 3: Implement `server/services/judge0.ts`:**

```ts
import { logger } from '../lib/logger';
import type { CodeExecutor, ExecRequest, ExecResult } from './executor';

// Judge0 CE stable language IDs, keyed by the names the client sends.
const LANGUAGE_IDS: Record<string, number> = {
    'javascript': 63,
    'typescript': 74,
    'python': 71,
    'java': 62,
    'c++': 54,
    'cpp': 54,
    'go': 60,
};

export const languageIdFor = (language: string): number | null =>
    LANGUAGE_IDS[language] ?? null;

interface Judge0Response {
    stdout: string | null;
    stderr: string | null;
    compile_output: string | null;
    status: { id: number; description: string };
}

const fromB64 = (v: string | null): string => (v ? Buffer.from(v, 'base64').toString('utf8') : '');

export function normalizeJudge0Response(res: Judge0Response): ExecResult {
    const stdout = fromB64(res.stdout);
    let stderr = fromB64(res.stderr);
    const compile = fromB64(res.compile_output);
    if (compile) stderr = stderr ? `${compile}\n${stderr}` : compile;
    const accepted = res.status?.id === 3;
    if (!accepted && !stderr) stderr = res.status?.description || 'Execution failed';
    return { stdout, stderr, exitCode: accepted ? 0 : 1 };
}

export interface Judge0Config {
    apiUrl: string;
    apiKey?: string;
    authHeader?: string; // default X-Auth-Token; X-RapidAPI-Key (RapidAPI); Authorization (Sulu)
}

export class Judge0Executor implements CodeExecutor {
    constructor(private config: Judge0Config) {}

    async execute({ language, code }: ExecRequest): Promise<ExecResult> {
        const languageId = languageIdFor(language);
        if (languageId === null) {
            return { stdout: '', stderr: `Unsupported language: ${language}`, exitCode: 1 };
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.config.apiKey) headers[this.config.authHeader || 'X-Auth-Token'] = this.config.apiKey;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 35_000);
        try {
            const response = await fetch(`${this.config.apiUrl}/submissions?base64_encoded=true&wait=true`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    source_code: Buffer.from(code, 'utf8').toString('base64'),
                    language_id: languageId,
                }),
                signal: controller.signal,
            });
            if (!response.ok) {
                logger.warn({ status: response.status }, 'judge0 request failed');
                return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
            }
            return normalizeJudge0Response(await response.json() as Judge0Response);
        } catch (err) {
            logger.error({ err }, 'judge0 request error');
            return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
        } finally {
            clearTimeout(timeout);
        }
    }
}
```

- [ ] **Step 4: Run → PASS** (executor.ts types arrive in Task 4 — write both before running if tsc complains; vitest is runtime-only so type imports are erased). **Step 5: Commit** `feat(server): Judge0 executor driver`

---

### Task 4: Executor interface, mock, factory (TDD)

**Files:** Create `server/services/executor.ts`, `server/__tests__/executor.test.ts`

- [ ] **Step 1: Failing test:**

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { createExecutor, MockExecutor } from '../services/executor';
import { Judge0Executor } from '../services/judge0';

describe('createExecutor', () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; });

    it('returns MockExecutor when nothing is configured', () => {
        delete process.env.EXECUTOR; delete process.env.JUDGE0_API_URL;
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });

    it('returns Judge0Executor when JUDGE0_API_URL is set', () => {
        process.env.JUDGE0_API_URL = 'http://localhost:2358';
        delete process.env.EXECUTOR;
        expect(createExecutor()).toBeInstanceOf(Judge0Executor);
    });

    it('EXECUTOR=mock forces the mock even with a URL set', () => {
        process.env.JUDGE0_API_URL = 'http://localhost:2358';
        process.env.EXECUTOR = 'mock';
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });
});

describe('MockExecutor', () => {
    it('returns canned output', async () => {
        const result = await new MockExecutor().execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('[Mock]');
    });
});
```

- [ ] **Step 2: Run → FAIL.** **Step 3: Implement `server/services/executor.ts`:**

```ts
import { logger } from '../lib/logger';
import { Judge0Executor } from './judge0';

export interface ExecRequest { language: string; code: string; }
export interface ExecResult { stdout: string; stderr: string; exitCode: number; }

export interface CodeExecutor {
    execute(req: ExecRequest): Promise<ExecResult>;
}

export class MockExecutor implements CodeExecutor {
    async execute({ language }: ExecRequest): Promise<ExecResult> {
        return {
            stdout: `[Mock] Simulated ${language} run — configure JUDGE0_API_URL for real execution.\nHello CodeCollab!`,
            stderr: '',
            exitCode: 0,
        };
    }
}

export function createExecutor(): CodeExecutor {
    const kind = process.env.EXECUTOR || (process.env.JUDGE0_API_URL ? 'judge0' : 'mock');
    if (kind === 'judge0' && process.env.JUDGE0_API_URL) {
        logger.info({ apiUrl: process.env.JUDGE0_API_URL }, 'using Judge0 executor');
        return new Judge0Executor({
            apiUrl: process.env.JUDGE0_API_URL,
            apiKey: process.env.JUDGE0_API_KEY,
            authHeader: process.env.JUDGE0_AUTH_HEADER,
        });
    }
    logger.info('using Mock executor (no JUDGE0_API_URL configured)');
    return new MockExecutor();
}
```

- [ ] **Step 4: Run all server tests → PASS.** **Step 5: Commit** `feat(server): executor abstraction with mock + factory`

---

### Task 5: Wire executor into rooms/index; delete Piston

**Files:** Modify `server/rooms.ts`, `server/index.ts`; Delete `server/services/piston.ts`

- [ ] **Step 1:** `server/rooms.ts` — add imports and change the signature:

```ts
import type { CodeExecutor } from './services/executor';
import { consumeDailyQuota } from './lib/quota';
```

```ts
export function registerRoomHandlers(io: Server, socket: Socket, store: Store, executor: CodeExecutor) {
```

Add above `registerRoomHandlers`:

```ts
const EXEC_DAILY_LIMIT = Number(process.env.EXEC_DAILY_LIMIT) || 50;
```

Replace the `execute-code` handler body:

```ts
    socket.on('execute-code', withValidation('execute-code', schemas['execute-code'], async ({ roomId, language, code }, ack) => {
        if (!isMember(roomId)) { ack?.({ stdout: '', stderr: 'Not a member of this room.', exitCode: 1 }); return; }
        if (!executeLimiter.tryRemove(userId)) {
            ack?.({ stdout: '', stderr: 'Rate limit reached — wait a few seconds and try again.', exitCode: 1 });
            return;
        }
        if (!(await consumeDailyQuota(store, userId, EXEC_DAILY_LIMIT))) {
            ack?.({ stdout: '', stderr: `Daily execution quota reached (${EXEC_DAILY_LIMIT}/day). Resets at midnight UTC.`, exitCode: 1 });
            return;
        }
        try {
            ack?.(await executor.execute({ language, code }));
        } catch (err) {
            log.error({ err, roomId, language }, 'execute-code failed');
            ack?.({ stdout: '', stderr: (err as Error).message, exitCode: 1 });
        }
    }));
```

- [ ] **Step 2:** `server/index.ts` — create and inject:

```ts
import { createExecutor } from './services/executor';
// after createStore():
const executor = createExecutor();
// in the connection handler:
registerRoomHandlers(io, socket, store, executor);
```

- [ ] **Step 3:** `git rm server/services/piston.ts`. Verify `Grep -ri piston server/` only matches nothing (the dynamic import is gone).

- [ ] **Step 4:** `npx tsc --noEmit && npx vitest run` → clean/PASS. Boot the server (`DEV_MODE=true`, no Judge0 env) and run the smoke script — still passes; log shows "using Mock executor".

- [ ] **Step 5: Commit** `feat(server): execute through injected executor with daily quota; remove Piston`

---

### Task 6: Client rename piston → runtime

**Files:** Modify `src/constants/languages.ts`, `src/features/workspace/WorkspaceLayout.tsx`

- [ ] **Step 1:** In `languages.ts`: rename the `piston` field to `runtime` in the type and all six entries (values unchanged — they're the names the server maps to Judge0 IDs).
- [ ] **Step 2:** In `WorkspaceLayout.tsx`: `config.piston` → `config.runtime` (the `execute-code` emit), and rename `cleanPistonOutput` → `cleanRuntimeOutput` (same regex) at the definition and both call sites.
- [ ] **Step 3:** `npx tsc --noEmit && npx vite build` → clean. `Grep -ri piston src/` → no matches.
- [ ] **Step 4: Commit** `refactor(client): runtime-neutral language map and output cleanup`

---

### Task 7: Docker stack for self-hosted Judge0

**Files:** Create `docker/judge0/docker-compose.yml`, `docker/judge0/judge0.conf.example`; modify `.gitignore`, `.env.example`

- [ ] **Step 1: `docker/judge0/docker-compose.yml`:**

```yaml
# Self-hosted Judge0 CE — run from this directory:
#   cp judge0.conf.example judge0.conf   (then set the passwords)
#   docker compose up -d
#
# Windows: run inside WSL2. Judge0's isolate sandbox needs cgroup v1:
# add to %UserProfile%\.wslconfig and `wsl --shutdown`:
#   [wsl2]
#   kernelCommandLine = systemd.unified_cgroup_hierarchy=0 swapaccount=1
#
# API: http://localhost:2358  (then set JUDGE0_API_URL=http://localhost:2358 in .env)
x-logging: &default-logging
  logging:
    driver: json-file
    options: { max-size: "100m" }

services:
  server:
    image: judge0/judge0:1.13.1
    volumes:
      - ./judge0.conf:/judge0.conf:ro
    ports:
      - "2358:2358"
    privileged: true
    restart: always
    <<: *default-logging

  workers:
    image: judge0/judge0:1.13.1
    command: ["./scripts/workers"]
    volumes:
      - ./judge0.conf:/judge0.conf:ro
    privileged: true
    restart: always
    <<: *default-logging

  db:
    image: postgres:16.2
    env_file: judge0.conf
    volumes:
      - judge0-db:/var/lib/postgresql/data/
    restart: always
    <<: *default-logging

  redis:
    image: redis:7.2.4
    command: ["bash", "-c", "docker-entrypoint.sh --appendonly no --requirepass \"$$REDIS_PASSWORD\""]
    env_file: judge0.conf
    restart: always
    <<: *default-logging

volumes:
  judge0-db:
```

- [ ] **Step 2: `docker/judge0/judge0.conf.example`** (the two passwords are the only required settings):

```ini
# Copy to judge0.conf and set strong random values.
REDIS_PASSWORD=change-me-redis
POSTGRES_PASSWORD=change-me-postgres
POSTGRES_USER=judge0
POSTGRES_DB=judge0
# Optional: require this token in the X-Auth-Token header (then set JUDGE0_API_KEY to match)
# AUTHN_TOKEN=
```

- [ ] **Step 3:** Add `docker/judge0/judge0.conf` to `.gitignore` (secrets stay local).

- [ ] **Step 4:** `.env.example` — replace the Piston block with:

```
# ── Code execution (Judge0) ──────────────────────────────────────────────
# Leave JUDGE0_API_URL empty to use the offline mock executor.
# Cloud (Sulu):     https://judge0-ce.p.sulu.sh   + JUDGE0_AUTH_HEADER=Authorization, JUDGE0_API_KEY="Bearer <token>"
# Cloud (RapidAPI): https://judge0-ce.p.rapidapi.com + JUDGE0_AUTH_HEADER=X-RapidAPI-Key
# Self-hosted:      http://localhost:2358 (docker/judge0/)
EXECUTOR=
JUDGE0_API_URL=
JUDGE0_API_KEY=
JUDGE0_AUTH_HEADER=
EXEC_DAILY_LIMIT=50
```

Remove `PISTON_API_URL` from `.env.example` and local `.env`.

- [ ] **Step 5: Commit** `feat(infra): docker compose stack for self-hosted Judge0`

---

### Task 8: Full verification

- [ ] `npx vitest run` → all pass; `npx tsc --noEmit` → clean; `npx vite build` → green
- [ ] `Grep -ri piston server/ src/` → no matches (acceptance criterion 4)
- [ ] Boot server with `EXECUTOR=mock`, run smoke script → passes; emit `execute-code` from smoke client returns `[Mock]` output
- [ ] Manual (when desired): start Judge0 in WSL2, set `JUDGE0_API_URL=http://localhost:2358`, run real code
- [ ] Commit any stragglers

## Acceptance traceability

| Spec criterion | Task |
|---|---|
| 1. Mock works offline | 4, 8 |
| 2. Judge0 via env config | 3, 4, 5 |
| 3. Daily quota + burst limit | 1, 2, 5 |
| 4. No Piston anywhere | 5, 6 |
| 5. Compose stack works | 7 (manual verify) |
| 6. Tests/typecheck/build green | 8 |
