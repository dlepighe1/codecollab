# Phase 1: Security & Stability Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Authenticate every realtime connection (Socket.IO + Hocuspocus) with Clerk, enforce host-only authorization, fix the broken Upstash client, make Yjs the sole owner of file content, remove the browser-side Piston path, and add CORS/validation/logging.

**Architecture:** The monolithic `server/index.ts` is split into focused modules (auth, validation, rooms, collab, redis store, logger, rate limit). Identity comes from a verified Clerk token (or a dev bypass when `DEV_MODE=true`) stored on `socket.data` — client-supplied user IDs are never trusted. File content persists as an encoded Y.Doc in Redis via Hocuspocus hooks; the file-tree JSON keeps metadata only.

**Tech Stack:** Express 5, Socket.IO 4, Hocuspocus 3, Yjs, `@clerk/backend`, `@upstash/redis` (REST), zod, pino, vitest, tsx. Client: React 19, `@clerk/clerk-react`, `socket.io-client`, `@hocuspocus/provider`.

**Spec:** `docs/superpowers/specs/2026-06-11-security-stability-hardening-design.md`

---

## File structure

| File | Responsibility |
|---|---|
| `server/lib/logger.ts` (new) | pino logger singleton |
| `server/lib/rateLimit.ts` (new) | per-key token bucket |
| `server/templates.ts` (new) | language starter templates (moved from index.ts) |
| `server/auth.ts` (new) | Clerk/dev identity resolution + Socket.IO middleware |
| `server/validation.ts` (new) | zod schemas + `withValidation` wrapper |
| `server/services/redis.ts` (modify) | `Store` interface, `InMemoryStore`, `UpstashStore`, `createStore()` |
| `server/rooms.ts` (new) | all Socket.IO event handlers (identity-based, validated, authorized) |
| `server/collab.ts` (new) | Hocuspocus instance: auth, Y.Doc load/store/seed |
| `server/index.ts` (rewrite) | bootstrap only: express, CORS, http, io, hocuspocus upgrade wiring |
| `server/workers/piston-runner.ts` (delete) | dead code |
| `src/features/auth/tokenBridge.ts` (new) | module-level Clerk `getToken` registry |
| `src/features/auth/ClerkAuthProvider.tsx` (modify) | registers getToken via bridge |
| `src/stores/EventSocketContext.tsx` (modify) | auth handshake, env URL, no identity in payloads |
| `src/features/workspace/collaboration/useCollaboration.ts` (modify) | token + `enabled` gate |
| `src/features/workspace/WorkspaceLayout.tsx` (modify) | collab-ready gate, run-via-socket, ydoc-based download |
| `src/lib/piston.ts` + `src/lib/workers/piston.worker.ts` (delete) | client execution path removed |
| `.env.example` (new) | documented env vars |
| `scripts/smoke-socket.mjs` (new) | integration smoke: unauthenticated socket rejected |

Server tests live in `server/__tests__/`.

---

### Task 1: Dependencies and scripts

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Install dependencies**

```bash
npm install @clerk/backend zod pino
npm install -D vitest
```

- [ ] **Step 2: Add scripts to package.json**

In `package.json`, replace the `"scripts"` block with:

```json
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "server": "tsx server/index.ts",
    "test": "vitest run",
    "test:watch": "vitest"
  },
```

- [ ] **Step 3: Verify vitest runs (no tests yet)**

Run: `npx vitest run --passWithNoTests`
Expected: "No test files found, exiting with code 0"

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: add clerk/backend, zod, pino, vitest and server/test scripts"
```

---

### Task 2: Logger and language templates modules

**Files:**
- Create: `server/lib/logger.ts`
- Create: `server/templates.ts`

- [ ] **Step 1: Create `server/lib/logger.ts`**

```ts
import pino from 'pino';

export const logger = pino({
    level: process.env.LOG_LEVEL || 'info',
});
```

- [ ] **Step 2: Create `server/templates.ts`** (moved verbatim from `server/index.ts:65-72`)

```ts
export const LANGUAGE_TEMPLATES: Record<string, { ext: string; content: string }> = {
    'javascript': { ext: 'js', content: 'console.log("Hello CodeCollab!");' },
    'typescript': { ext: 'ts', content: 'const msg: string = "Hello CodeCollab!";\nconsole.log(msg);' },
    'python': { ext: 'py', content: 'print("Hello CodeCollab!")' },
    'java': { ext: 'java', content: 'public class Main {\n\tpublic static void main(String[] args) {\n\t\tSystem.out.println("Hello CodeCollab!");\n\t}\n}' },
    'cpp': { ext: 'cpp', content: '#include <iostream>\n\nint main() {\n\tstd::cout << "Hello CodeCollab!" << std::endl;\n\treturn 0;\n}' },
    'go': { ext: 'go', content: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello CodeCollab!")\n}' }
};

// Maps a room language to a template key ('c++' alias normalized)
export const templateKeyFor = (language: string | undefined): string => {
    const lang = language === 'c++' ? 'cpp' : (language || 'javascript');
    return LANGUAGE_TEMPLATES[lang] ? lang : 'javascript';
};
```

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors (pre-existing errors, if any, are unchanged)

- [ ] **Step 4: Commit**

```bash
git add server/lib/logger.ts server/templates.ts
git commit -m "feat(server): add pino logger and extract language templates"
```

---

### Task 3: Token-bucket rate limiter (TDD)

**Files:**
- Create: `server/lib/rateLimit.ts`
- Test: `server/__tests__/rateLimit.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TokenBucket } from '../lib/rateLimit';

describe('TokenBucket', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('allows up to capacity immediately, then rejects', () => {
        const bucket = new TokenBucket(5, 5 / 60); // 5 burst, 5/min refill
        for (let i = 0; i < 5; i++) expect(bucket.tryRemove('user-1')).toBe(true);
        expect(bucket.tryRemove('user-1')).toBe(false);
    });

    it('tracks keys independently', () => {
        const bucket = new TokenBucket(1, 1 / 60);
        expect(bucket.tryRemove('a')).toBe(true);
        expect(bucket.tryRemove('a')).toBe(false);
        expect(bucket.tryRemove('b')).toBe(true);
    });

    it('refills over time', () => {
        const bucket = new TokenBucket(1, 1 / 60); // 1 token per minute
        expect(bucket.tryRemove('a')).toBe(true);
        expect(bucket.tryRemove('a')).toBe(false);
        vi.advanceTimersByTime(61_000);
        expect(bucket.tryRemove('a')).toBe(true);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/__tests__/rateLimit.test.ts`
Expected: FAIL — cannot resolve `../lib/rateLimit`

- [ ] **Step 3: Create `server/lib/rateLimit.ts`**

```ts
interface BucketState { tokens: number; last: number; }

export class TokenBucket {
    private buckets = new Map<string, BucketState>();

    constructor(private capacity: number, private refillPerSec: number) {}

    tryRemove(key: string): boolean {
        const now = Date.now();
        const b = this.buckets.get(key) ?? { tokens: this.capacity, last: now };
        b.tokens = Math.min(this.capacity, b.tokens + ((now - b.last) / 1000) * this.refillPerSec);
        b.last = now;
        const allowed = b.tokens >= 1;
        if (allowed) b.tokens -= 1;
        this.buckets.set(key, b);
        return allowed;
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/__tests__/rateLimit.test.ts`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add server/lib/rateLimit.ts server/__tests__/rateLimit.test.ts
git commit -m "feat(server): add per-key token bucket rate limiter"
```

---

### Task 4: Identity resolution (TDD on the pure part)

**Files:**
- Create: `server/auth.ts`
- Test: `server/__tests__/auth.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { resolveDevIdentity, parseHocuspocusDevToken } from '../auth';

describe('resolveDevIdentity', () => {
    it('returns identity for a dev- prefixed user when devMode is on', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-alice', name: 'Alice' } }, true);
        expect(id).toEqual({ userId: 'dev-alice', userName: 'Alice' });
    });

    it('returns null when devMode is off', () => {
        expect(resolveDevIdentity({ devUser: { id: 'dev-alice', name: 'Alice' } }, false)).toBeNull();
    });

    it('rejects ids without the dev- prefix', () => {
        expect(resolveDevIdentity({ devUser: { id: 'user_clerk123', name: 'Mallory' } }, true)).toBeNull();
    });

    it('returns null when no devUser provided', () => {
        expect(resolveDevIdentity({ token: 'something' }, true)).toBeNull();
    });
});

describe('parseHocuspocusDevToken', () => {
    it('extracts a dev- user id from a dev: token', () => {
        expect(parseHocuspocusDevToken('dev:dev-alice', true)).toBe('dev-alice');
    });
    it('returns null when devMode is off', () => {
        expect(parseHocuspocusDevToken('dev:dev-alice', false)).toBeNull();
    });
    it('returns null for malformed tokens', () => {
        expect(parseHocuspocusDevToken('dev:user_clerk123', true)).toBeNull();
        expect(parseHocuspocusDevToken('eyJhbGciOi...', true)).toBeNull();
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/__tests__/auth.test.ts`
Expected: FAIL — cannot resolve `../auth`

- [ ] **Step 3: Create `server/auth.ts`**

```ts
import { verifyToken } from '@clerk/backend';
import type { Socket } from 'socket.io';
import { logger } from './lib/logger';

export interface Identity {
    userId: string;
    userName: string;
}

export interface AuthInput {
    token?: string;
    devUser?: { id?: string; name?: string };
}

export const isDevMode = () => process.env.DEV_MODE === 'true';

// Pure: accepts a dev identity only in dev mode and only with the dev- prefix.
export function resolveDevIdentity(input: AuthInput, devMode: boolean): Identity | null {
    if (!devMode) return null;
    const devUser = input.devUser;
    if (devUser && typeof devUser.id === 'string' && devUser.id.startsWith('dev-')) {
        return { userId: devUser.id, userName: typeof devUser.name === 'string' ? devUser.name : 'Dev User' };
    }
    return null;
}

// Pure: Hocuspocus dev tokens look like "dev:dev-<id>".
export function parseHocuspocusDevToken(token: string | undefined, devMode: boolean): string | null {
    if (!devMode || !token || !token.startsWith('dev:')) return null;
    const userId = token.slice(4);
    return userId.startsWith('dev-') ? userId : null;
}

export async function verifyClerkToken(token: string): Promise<Identity> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) throw new Error('CLERK_SECRET_KEY is not configured');
    const claims = await verifyToken(token, { secretKey });
    return { userId: claims.sub, userName: (claims as Record<string, unknown>).name as string || '' };
}

export async function resolveIdentity(input: AuthInput): Promise<Identity> {
    const dev = resolveDevIdentity(input, isDevMode());
    if (dev) return dev;
    if (!input.token) throw new Error('missing auth token');
    return verifyClerkToken(input.token);
}

// Socket.IO middleware: rejects the connection unless identity resolves.
export async function authenticateSocket(socket: Socket, next: (err?: Error) => void) {
    try {
        const identity = await resolveIdentity((socket.handshake.auth ?? {}) as AuthInput);
        socket.data.userId = identity.userId;
        socket.data.userName = identity.userName;
        next();
    } catch (err) {
        logger.warn({ reason: (err as Error).message }, 'socket auth rejected');
        next(new Error('unauthorized'));
    }
}

// Hocuspocus token check: dev token or Clerk token → userId.
export async function resolveHocuspocusUser(token: string | undefined): Promise<string> {
    const devUserId = parseHocuspocusDevToken(token, isDevMode());
    if (devUserId) return devUserId;
    if (!token) throw new Error('missing token');
    const identity = await verifyClerkToken(token);
    return identity.userId;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/__tests__/auth.test.ts`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add server/auth.ts server/__tests__/auth.test.ts
git commit -m "feat(server): Clerk + dev-mode identity resolution and socket auth middleware"
```

---

### Task 5: Payload validation (TDD)

**Files:**
- Create: `server/validation.ts`
- Test: `server/__tests__/validation.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect, vi } from 'vitest';
import { schemas, withValidation } from '../validation';

describe('schemas', () => {
    it('accepts a valid join-room payload', () => {
        const result = schemas['join-room'].safeParse({
            roomId: 'room-1',
            user: { id: 'ignored', name: 'Alice' },
            config: { language: 'python', name: 'My Room', type: 'Collab' },
        });
        expect(result.success).toBe(true);
    });

    it('rejects join-room without roomId', () => {
        expect(schemas['join-room'].safeParse({ user: {} }).success).toBe(false);
    });

    it('rejects execute-code with a non-string code', () => {
        expect(schemas['execute-code'].safeParse({ roomId: 'r', language: 'python', code: 42 }).success).toBe(false);
    });

    it('rejects oversized code payloads', () => {
        const big = 'x'.repeat(200_001);
        expect(schemas['execute-code'].safeParse({ roomId: 'r', language: 'python', code: big }).success).toBe(false);
    });

    it('accepts file:move with null targetFolderId', () => {
        expect(schemas['file:move'].safeParse({ roomId: 'r', fileId: 'f1', targetFolderId: null }).success).toBe(true);
    });
});

describe('withValidation', () => {
    it('invokes the handler with parsed data', () => {
        const handler = vi.fn();
        const wrapped = withValidation('check-room', schemas['check-room'], handler);
        wrapped({ roomId: 'abc' }, () => {});
        expect(handler).toHaveBeenCalledWith({ roomId: 'abc' }, expect.any(Function));
    });

    it('drops invalid payloads without calling the handler', () => {
        const handler = vi.fn();
        const wrapped = withValidation('check-room', schemas['check-room'], handler);
        wrapped({ roomId: 123 }, undefined);
        expect(handler).not.toHaveBeenCalled();
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/__tests__/validation.test.ts`
Expected: FAIL — cannot resolve `../validation`

- [ ] **Step 3: Create `server/validation.ts`**

```ts
import { z } from 'zod';
import { logger } from './lib/logger';

const roomId = z.string().min(1).max(64);
const nodeId = z.string().min(1).max(128);
const shortString = z.string().min(1).max(256);

// File-tree nodes are metadata only — content is never accepted over tree events.
const fileNode: z.ZodType<unknown> = z.lazy(() =>
    z.object({
        id: nodeId,
        name: shortString,
        type: z.enum(['file', 'folder']),
        language: z.string().max(32).optional(),
        isOpen: z.boolean().optional(),
        children: z.array(fileNode).optional(),
    })
);

export const schemas = {
    'check-room': z.object({ roomId }),
    'delete-room': z.object({ roomId }),
    'join-room': z.object({
        roomId,
        user: z.object({}).passthrough().optional(),
        config: z.object({
            language: z.string().max(32).optional(),
            name: z.string().max(128).optional(),
            type: z.string().max(32).optional(),
        }).optional(),
    }),
    'user:presence-update': z.object({ roomId, activeTab: z.enum(['editor', 'whiteboard']) }),
    'user:status-change': z.object({ roomId, status: z.enum(['active', 'away']) }),
    'pause-room': z.object({ roomId }),
    'leave-room': z.object({ roomId }),
    'kick-user': z.object({ roomId, targetUserId: shortString }),
    'terminal:output': z.object({
        roomId,
        line: z.object({ type: z.enum(['stdout', 'stderr', 'info', 'system']), text: z.string().max(10_000) }),
    }),
    'execute-code': z.object({ roomId, language: z.string().min(1).max(32), code: z.string().max(200_000) }),
    'file:create': z.object({ roomId, file: fileNode, parentId: nodeId.nullish() }),
    'file:rename': z.object({ roomId, fileId: nodeId, name: shortString }),
    'file:delete': z.object({ roomId, fileId: nodeId }),
    'file:move': z.object({ roomId, fileId: nodeId, targetFolderId: nodeId.nullable() }),
    'whiteboard:draw': z.object({ roomId, elements: z.array(z.unknown()).max(5000) }),
    'cursor:move-editor': z.object({ roomId, cursor: z.object({}).passthrough() }),
    'cursor:move-whiteboard': z.object({ roomId, cursor: z.object({}).passthrough() }),
} as const;

type Ack = (...args: unknown[]) => void;

export function withValidation<T>(
    event: string,
    schema: z.ZodType<T>,
    handler: (data: T, ack?: Ack) => void | Promise<void>
) {
    return (payload: unknown, maybeAck?: unknown) => {
        const ack = typeof maybeAck === 'function' ? (maybeAck as Ack) : undefined;
        const result = schema.safeParse(payload);
        if (!result.success) {
            logger.warn({ event, issues: result.error.issues.slice(0, 3) }, 'invalid payload dropped');
            return;
        }
        return handler(result.data, ack);
    };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/__tests__/validation.test.ts`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add server/validation.ts server/__tests__/validation.test.ts
git commit -m "feat(server): zod schemas and validation wrapper for socket events"
```

---

### Task 6: Store interface, UpstashStore, createStore (TDD)

**Files:**
- Modify: `server/services/redis.ts`
- Test: `server/__tests__/redis.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import { InMemoryStore } from '../services/redis';
import type { Store } from '../services/redis';

describe('InMemoryStore', () => {
    const make = (): Store => new InMemoryStore();

    it('hSet/hGet/hGetAll round-trips strings', async () => {
        const s = make();
        await s.hSet('k', 'f', 'v');
        expect(await s.hGet('k', 'f')).toBe('v');
        await s.hSet('k', { a: '1', b: '2' });
        expect(await s.hGetAll('k')).toEqual({ f: 'v', a: '1', b: '2' });
    });

    it('exists/del/hLen/hDel behave like Redis', async () => {
        const s = make();
        expect(await s.exists('k')).toBe(0);
        await s.hSet('k', 'f', 'v');
        expect(await s.exists('k')).toBe(1);
        expect(await s.hLen('k')).toBe(1);
        expect(await s.hDel('k', 'f')).toBe(1);
        expect(await s.hDel('k', 'f')).toBe(0);
        await s.hSet('k', 'f', 'v');
        expect(await s.del('k')).toBeGreaterThan(0);
        expect(await s.exists('k')).toBe(0);
    });

    it('set operations work', async () => {
        const s = make();
        expect(await s.sAdd('set', 'm1')).toBe(1);
        expect(await s.sAdd('set', 'm1')).toBe(0);
        await s.sAdd('set', 'm2');
        expect((await s.sMembers('set')).sort()).toEqual(['m1', 'm2']);
        expect(await s.sRem('set', 'm1')).toBe(1);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/__tests__/redis.test.ts`
Expected: FAIL — `Store` type not exported

- [ ] **Step 3: Update `server/services/redis.ts`**

Add at the top of the file (before `InMemoryStore`), replacing the existing two-line header comment:

```ts
// Storage layer: Store interface with Upstash (REST) and in-memory implementations.
import { Redis } from '@upstash/redis';
import { logger } from '../lib/logger';

export interface Store {
    connect(): Promise<void>;
    exists(key: string): Promise<number>;
    hSet(key: string, fieldOrObject: string | Record<string, string>, value?: string): Promise<number>;
    hGet(key: string, field: string): Promise<string | null>;
    hGetAll(key: string): Promise<Record<string, string>>;
    hDel(key: string, field: string): Promise<number>;
    hLen(key: string): Promise<number>;
    del(key: string): Promise<number>;
    sAdd(key: string, member: string): Promise<number>;
    sMembers(key: string): Promise<string[]>;
    sRem(key: string, member: string): Promise<number>;
}
```

Change the class declaration `export class InMemoryStore {` to `export class InMemoryStore implements Store {` and delete its `on(...)` method (no longer needed). Then append at the end of the file:

```ts
export class UpstashStore implements Store {
    private redis: Redis;

    constructor() {
        this.redis = new Redis({
            url: process.env.UPSTASH_REDIS_REST_URL!,
            token: process.env.UPSTASH_REDIS_REST_TOKEN!,
            // Server code JSON.parses stored values itself — keep raw strings.
            automaticDeserialization: false,
        });
    }

    async connect(): Promise<void> { await this.redis.ping(); }
    async exists(key: string): Promise<number> { return this.redis.exists(key); }

    async hSet(key: string, fieldOrObject: string | Record<string, string>, value?: string): Promise<number> {
        const obj = typeof fieldOrObject === 'object' ? fieldOrObject : { [fieldOrObject]: value ?? '' };
        return this.redis.hset(key, obj);
    }

    async hGet(key: string, field: string): Promise<string | null> {
        return (await this.redis.hget(key, field)) as string | null;
    }

    async hGetAll(key: string): Promise<Record<string, string>> {
        return ((await this.redis.hgetall(key)) ?? {}) as Record<string, string>;
    }

    async hDel(key: string, field: string): Promise<number> { return this.redis.hdel(key, field); }
    async hLen(key: string): Promise<number> { return this.redis.hlen(key); }
    async del(key: string): Promise<number> { return this.redis.del(key); }
    async sAdd(key: string, member: string): Promise<number> { return this.redis.sadd(key, member); }
    async sMembers(key: string): Promise<string[]> { return (await this.redis.smembers(key)) as string[]; }
    async sRem(key: string, member: string): Promise<number> { return this.redis.srem(key, member); }
}

export async function createStore(): Promise<Store> {
    if (isRedisConfigured) {
        try {
            const store = new UpstashStore();
            await store.connect();
            logger.info('Connected to Upstash Redis (REST)');
            return store;
        } catch (err) {
            logger.error({ err }, 'Upstash connection failed — falling back to InMemoryStore');
        }
    }
    const mem = new InMemoryStore();
    await mem.connect();
    logger.info('Using InMemoryStore (no Redis configured)');
    return mem;
}
```

Also remove the `console.log` inside `InMemoryStore.connect()` (the factory logs instead) — make `connect()` a no-op: `async connect(): Promise<void> {}`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/__tests__/redis.test.ts`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add server/services/redis.ts server/__tests__/redis.test.ts
git commit -m "fix(server): replace broken node-redis usage with Upstash REST store behind Store interface"
```

---

### Task 7: Room socket handlers (identity-based, authorized)

**Files:**
- Create: `server/rooms.ts`

This module replaces the entire `io.on('connection', ...)` body from the old `server/index.ts`. Key changes vs. the old code: identity from `socket.data.userId` (never from payloads), host checks on `delete-room`/`kick-user`, membership checks via `socket.rooms.has(roomId)` (in-memory — no Redis hit per event), validation wrappers, logged catches, rate-limited `execute-code`, and **no `file:update` handler** (Yjs owns content; tree nodes store metadata only).

- [ ] **Step 1: Create `server/rooms.ts`**

```ts
import type { Server, Socket } from 'socket.io';
import type { Store } from './services/redis';
import { schemas, withValidation } from './validation';
import { addNodeToTree, deleteNodeFromTree, updateNodeInTree } from './helpers/tree';
import { templateKeyFor, LANGUAGE_TEMPLATES } from './templates';
import { TokenBucket } from './lib/rateLimit';
import { logger } from './lib/logger';

const executeLimiter = new TokenBucket(5, 5 / 60); // 5 runs burst, refills at 5/min per user

export function registerRoomHandlers(io: Server, socket: Socket, store: Store) {
    const userId = socket.data.userId as string;
    const userName = socket.data.userName as string;
    const log = logger.child({ userId, socketId: socket.id });

    const isMember = (roomId: string) => socket.rooms.has(roomId);

    const touchRoom = async (roomId: string) => {
        try { await store.hSet(`room:${roomId}:config`, 'lastActive', Date.now().toString()); }
        catch (err) { log.error({ err, roomId }, 'failed to touch room'); }
    };

    socket.on('check-room', withValidation('check-room', schemas['check-room'], async ({ roomId }, ack) => {
        try { ack?.((await store.exists(`room:${roomId}:config`)) === 1); }
        catch (err) { log.error({ err, roomId }, 'check-room failed'); ack?.(false); }
    }));

    socket.on('get-user-rooms', async () => {
        try {
            const roomIds = await store.sMembers(`user:${userId}:rooms`);
            const rooms = [];
            for (const rId of roomIds) {
                const config = await store.hGetAll(`room:${rId}:config`);
                const usersCount = await store.hLen(`room:${rId}:users`);
                if (config && Object.keys(config).length > 0) {
                    rooms.push({ id: rId, name: config.name, type: config.type, language: config.language, lastActive: config.lastActive || config.created, participants: usersCount || 0, hostId: config.hostId });
                } else {
                    await store.sRem(`user:${userId}:rooms`, rId);
                }
            }
            rooms.sort((a, b) => Number(b.lastActive) - Number(a.lastActive));
            socket.emit('user-rooms-list', rooms);
        } catch (err) {
            log.error({ err }, 'get-user-rooms failed');
            socket.emit('user-rooms-list', []);
        }
    });

    socket.on('delete-room', withValidation('delete-room', schemas['delete-room'], async ({ roomId }) => {
        try {
            await store.sRem(`user:${userId}:rooms`, roomId);
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (config && config.hostId === userId) {
                await store.del(`room:${roomId}:config`);
                await store.del(`room:${roomId}:state`);
                await store.del(`room:${roomId}:users`);
                io.to(roomId).emit('session-ended');
                log.info({ roomId }, 'host deleted room');
            } else {
                await store.hDel(`room:${roomId}:users`, userId);
                io.to(roomId).emit('user:left', { userId, userName });
            }
        } catch (err) { log.error({ err, roomId }, 'delete-room failed'); }
    }));

    socket.on('join-room', withValidation('join-room', schemas['join-room'], async ({ roomId, user, config }) => {
        try {
            socket.join(roomId);
            // Identity is server-verified; payload user supplies cosmetic fields only.
            const participant = { ...(user ?? {}), id: userId, name: (user as Record<string, unknown>)?.name ?? userName, socketId: socket.id, status: 'active', activeTab: 'editor' };
            await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(participant));
            await store.sAdd(`user:${userId}:rooms`, roomId);

            let roomConfig = await store.hGetAll(`room:${roomId}:config`);
            const timestamp = Date.now().toString();
            if (!roomConfig || Object.keys(roomConfig).length === 0) {
                roomConfig = { language: config?.language || 'javascript', name: config?.name || 'Untitled Room', type: config?.type || 'Collab', created: timestamp, lastActive: timestamp, hostId: userId };
                await store.hSet(`room:${roomId}:config`, roomConfig);
            } else {
                await store.hSet(`room:${roomId}:config`, 'lastActive', timestamp);
                roomConfig.lastActive = timestamp;
            }

            const roomState = await store.hGetAll(`room:${roomId}:state`);
            let files = [];
            let whiteboard = [];
            if (roomState.files) { try { files = JSON.parse(roomState.files); } catch { files = []; } }
            if (!files || files.length === 0) {
                // Metadata only — content is seeded into the Y.Doc by the collab server.
                const langKey = templateKeyFor(roomConfig.language);
                files = [{ id: 'main', name: `main.${LANGUAGE_TEMPLATES[langKey].ext}`, type: 'file', language: langKey }];
                await store.hSet(`room:${roomId}:state`, 'files', JSON.stringify(files));
            }
            if (roomState.whiteboard) { try { whiteboard = JSON.parse(roomState.whiteboard); } catch { whiteboard = []; } }

            const usersMap = await store.hGetAll(`room:${roomId}:users`);
            const participants = Object.values(usersMap).map((u) => JSON.parse(u));
            socket.emit('room-state', { files, whiteboard, participants });
            socket.emit('room-config', roomConfig);
            socket.to(roomId).emit('user:joined', participant);
            log.info({ roomId }, 'user joined room');
        } catch (err) {
            log.error({ err, roomId }, 'join-room failed');
            socket.emit('room-state', { files: [], whiteboard: [], participants: [] });
        }
    }));

    const updateUserField = async (roomId: string, field: 'activeTab' | 'status', value: string, emitEvent: string) => {
        if (!isMember(roomId)) return;
        try {
            const userData = await store.hGet(`room:${roomId}:users`, userId);
            if (!userData) return;
            const u = JSON.parse(userData);
            u[field] = value;
            await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(u));
            io.to(roomId).emit(emitEvent, emitEvent === 'user:paused' ? { userId } : u);
        } catch (err) { log.error({ err, roomId, field }, 'user field update failed'); }
    };

    socket.on('user:presence-update', withValidation('user:presence-update', schemas['user:presence-update'], async ({ roomId, activeTab }) => {
        await updateUserField(roomId, 'activeTab', activeTab, 'user:updated');
    }));

    socket.on('user:status-change', withValidation('user:status-change', schemas['user:status-change'], async ({ roomId, status }) => {
        await updateUserField(roomId, 'status', status, 'user:updated');
    }));

    socket.on('pause-room', withValidation('pause-room', schemas['pause-room'], async ({ roomId }) => {
        await touchRoom(roomId);
        await updateUserField(roomId, 'status', 'paused', 'user:paused');
    }));

    socket.on('leave-room', withValidation('leave-room', schemas['leave-room'], async ({ roomId }) => {
        socket.leave(roomId);
    }));

    socket.on('kick-user', withValidation('kick-user', schemas['kick-user'], async ({ roomId, targetUserId }) => {
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (!config || config.hostId !== userId) {
                log.warn({ roomId, targetUserId }, 'non-host kick attempt ignored');
                return;
            }
            io.to(roomId).emit('user:kicked', { userId: targetUserId });
            await store.hDel(`room:${roomId}:users`, targetUserId);
            // Force the kicked user's sockets out of the room.
            const sockets = await io.in(roomId).fetchSockets();
            for (const s of sockets) {
                if (s.data.userId === targetUserId) s.leave(roomId);
            }
        } catch (err) { log.error({ err, roomId }, 'kick-user failed'); }
    }));

    socket.on('terminal:output', withValidation('terminal:output', schemas['terminal:output'], ({ roomId, line }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('terminal:output', line);
    }));

    socket.on('execute-code', withValidation('execute-code', schemas['execute-code'], async ({ roomId, language, code }, ack) => {
        if (!isMember(roomId)) { ack?.({ stdout: '', stderr: 'Not a member of this room.', exitCode: 1 }); return; }
        if (!executeLimiter.tryRemove(userId)) {
            ack?.({ stdout: '', stderr: 'Rate limit reached — wait a few seconds and try again.', exitCode: 1 });
            return;
        }
        try {
            const { executeCode } = await import('./services/piston.js');
            const result = await executeCode({ language, code });
            ack?.(result);
        } catch (err) {
            log.error({ err, roomId, language }, 'execute-code failed');
            ack?.({ stdout: '', stderr: (err as Error).message, exitCode: 1 });
        }
    }));

    const mutateTree = (event: 'file:create' | 'file:rename' | 'file:delete' | 'file:move') => {
        type Payloads = {
            'file:create': { roomId: string; file: unknown; parentId?: string | null };
            'file:rename': { roomId: string; fileId: string; name: string };
            'file:delete': { roomId: string; fileId: string };
            'file:move': { roomId: string; fileId: string; targetFolderId: string | null };
        };
        return withValidation(event, schemas[event] as never, async (data: Payloads[typeof event]) => {
            const { roomId } = data;
            if (!isMember(roomId)) return;
            socket.to(roomId).emit(event, data);
            try {
                const str = await store.hGet(`room:${roomId}:state`, 'files');
                const files = str ? JSON.parse(str) : [];
                if (event === 'file:create') {
                    const d = data as Payloads['file:create'];
                    addNodeToTree(files, d.parentId ?? null, d.file as never);
                } else if (event === 'file:rename') {
                    const d = data as Payloads['file:rename'];
                    updateNodeInTree(files, d.fileId, { name: d.name });
                } else if (event === 'file:delete') {
                    const d = data as Payloads['file:delete'];
                    deleteNodeFromTree(files, d.fileId);
                } else {
                    const d = data as Payloads['file:move'];
                    const moved = deleteNodeFromTree(files, d.fileId);
                    if (moved) addNodeToTree(files, d.targetFolderId, moved);
                }
                await store.hSet(`room:${roomId}:state`, 'files', JSON.stringify(files));
                await touchRoom(roomId);
            } catch (err) { log.error({ err, roomId, event }, 'tree mutation failed'); }
        });
    };

    socket.on('file:create', mutateTree('file:create'));
    socket.on('file:rename', mutateTree('file:rename'));
    socket.on('file:delete', mutateTree('file:delete'));
    socket.on('file:move', mutateTree('file:move'));

    socket.on('whiteboard:draw', withValidation('whiteboard:draw', schemas['whiteboard:draw'], async ({ roomId, elements }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('whiteboard:update', { elements });
        try {
            await store.hSet(`room:${roomId}:state`, 'whiteboard', JSON.stringify(elements));
            await touchRoom(roomId);
        } catch (err) { log.error({ err, roomId }, 'whiteboard persist failed'); }
    }));

    socket.on('cursor:move-editor', withValidation('cursor:move-editor', schemas['cursor:move-editor'], ({ roomId, cursor }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('cursor:editor', cursor);
    }));

    socket.on('cursor:move-whiteboard', withValidation('cursor:move-whiteboard', schemas['cursor:move-whiteboard'], ({ roomId, cursor }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('cursor:whiteboard', cursor);
    }));

    socket.on('disconnecting', async () => {
        for (const roomId of socket.rooms) {
            if (roomId === socket.id) continue;
            try {
                const userData = await store.hGet(`room:${roomId}:users`, userId);
                if (userData) {
                    const u = JSON.parse(userData);
                    u.status = 'paused';
                    await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(u));
                    socket.to(roomId).emit('user:paused', { userId });
                }
            } catch (err) { log.error({ err, roomId }, 'disconnect cleanup failed'); }
        }
    });
}
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no errors from `server/rooms.ts` (it isn't wired into index.ts yet — that's Task 9)

- [ ] **Step 3: Commit**

```bash
git add server/rooms.ts
git commit -m "feat(server): identity-based, validated, authorized room handlers"
```

---

### Task 8: Hocuspocus auth + Y.Doc persistence (TDD on seeding)

**Files:**
- Create: `server/collab.ts`
- Test: `server/__tests__/collab.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { restoreOrSeedDoc, encodeDoc } from '../collab';

describe('restoreOrSeedDoc', () => {
    it('seeds the main file template when no stored state exists', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'python');
        expect(doc.getText('file:main').toString()).toBe('print("Hello CodeCollab!")');
    });

    it('restores a stored doc instead of seeding', () => {
        const original = new Y.Doc();
        original.getText('file:main').insert(0, 'my edited code');
        const stored = encodeDoc(original);

        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, stored, 'python');
        expect(doc.getText('file:main').toString()).toBe('my edited code');
    });

    it('falls back to javascript for unknown languages', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'brainfuck');
        expect(doc.getText('file:main').toString()).toContain('console.log');
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run server/__tests__/collab.test.ts`
Expected: FAIL — cannot resolve `../collab`

- [ ] **Step 3: Create `server/collab.ts`**

```ts
import { Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import type { Store } from './services/redis';
import { resolveHocuspocusUser } from './auth';
import { LANGUAGE_TEMPLATES, templateKeyFor } from './templates';
import { logger } from './lib/logger';

export const encodeDoc = (doc: Y.Doc): string =>
    Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');

// Pure-ish (mutates the passed doc): restore from base64 update, or seed the template.
export function restoreOrSeedDoc(doc: Y.Doc, storedBase64: string | null, language: string | undefined): void {
    if (storedBase64) {
        Y.applyUpdate(doc, Buffer.from(storedBase64, 'base64'));
        return;
    }
    const template = LANGUAGE_TEMPLATES[templateKeyFor(language)];
    const ytext = doc.getText('file:main');
    if (ytext.length === 0) ytext.insert(0, template.content);
}

export function createCollabServer(store: Store): Hocuspocus {
    return new Hocuspocus({
        // Batches writes: at most one store every 2s, never delayed past 10s.
        debounce: 2000,
        maxDebounce: 10000,

        onAuthenticate: async ({ token, documentName }) => {
            const userId = await resolveHocuspocusUser(token);
            const member = await store.hGet(`room:${documentName}:users`, userId);
            if (!member) {
                logger.warn({ userId, documentName }, 'hocuspocus: non-member rejected');
                throw new Error('not a room member');
            }
            return { userId };
        },

        onLoadDocument: async ({ document, documentName }) => {
            try {
                const stored = await store.hGet(`room:${documentName}:state`, 'ydoc');
                const config = await store.hGetAll(`room:${documentName}:config`);
                restoreOrSeedDoc(document, stored, config.language);
            } catch (err) {
                logger.error({ err, documentName }, 'hocuspocus: load failed');
            }
            return document;
        },

        onStoreDocument: async ({ document, documentName }) => {
            try {
                await store.hSet(`room:${documentName}:state`, 'ydoc', encodeDoc(document));
            } catch (err) {
                logger.error({ err, documentName }, 'hocuspocus: store failed');
            }
        },

        onConnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client connected');
        },
        onDisconnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client disconnected');
        },
    });
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run server/__tests__/collab.test.ts`
Expected: 3 passed

- [ ] **Step 5: Commit**

```bash
git add server/collab.ts server/__tests__/collab.test.ts
git commit -m "feat(server): authenticated hocuspocus with Y.Doc persistence and template seeding"
```

---

### Task 9: Rewrite server/index.ts (bootstrap + CORS) and delete dead code

**Files:**
- Rewrite: `server/index.ts`
- Delete: `server/workers/piston-runner.ts` (dead code — nothing imports it)

- [ ] **Step 1: Replace the full contents of `server/index.ts`**

```ts
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { createStore } from './services/redis';
import { authenticateSocket } from './auth';
import { registerRoomHandlers } from './rooms';
import { createCollabServer } from './collab';
import { logger } from './lib/logger';

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));

app.get('/health', (_req, res) => { res.json({ ok: true }); });

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: ALLOWED_ORIGINS, methods: ['GET', 'POST'] },
});

const store = await createStore();
const hocuspocus = createCollabServer(store);

// Hocuspocus shares the HTTP server: /collaboration upgrades go to it,
// Socket.IO handles its own default-path upgrades.
const collabWss = new WebSocketServer({ noServer: true });
collabWss.on('connection', (ws, request) => { hocuspocus.handleConnection(ws, request); });
server.on('upgrade', (request, socket, head) => {
    if (request.url?.startsWith('/collaboration')) {
        collabWss.handleUpgrade(request, socket, head, (ws) => {
            collabWss.emit('connection', ws, request);
        });
    }
});

io.use(authenticateSocket);
io.on('connection', (socket) => {
    logger.info({ userId: socket.data.userId, socketId: socket.id }, 'socket connected');
    registerRoomHandlers(io, socket, store);
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => { logger.info(`Server running on http://localhost:${PORT}`); });
```

- [ ] **Step 2: Delete the dead worker**

```bash
git rm server/workers/piston-runner.ts
```

- [ ] **Step 3: Typecheck and run all server tests**

Run: `npx tsc --noEmit && npx vitest run`
Expected: typecheck clean, all tests pass

- [ ] **Step 4: Boot the server in dev mode and verify auth gate**

Run (PowerShell): `$env:DEV_MODE='true'; npx tsx server/index.ts` (leave running)
Expected log: "Using InMemoryStore" (or Upstash) then "Server running on http://localhost:3001"

In a second shell: `curl http://localhost:3001/health`
Expected: `{"ok":true}`

- [ ] **Step 5: Commit**

```bash
git add server/index.ts
git commit -m "feat(server): authenticated bootstrap with CORS allowlist; remove dead piston worker"
```

---

### Task 10: Client auth handshake (token bridge + socket context)

**Files:**
- Create: `src/features/auth/tokenBridge.ts`
- Modify: `src/features/auth/ClerkAuthProvider.tsx`
- Modify: `src/stores/EventSocketContext.tsx`

- [ ] **Step 1: Create `src/features/auth/tokenBridge.ts`**

```ts
// Bridges Clerk's hook-only getToken to non-component code (socket setup).
type GetToken = () => Promise<string | null>;

let clerkGetToken: GetToken | null = null;

export const registerGetToken = (fn: GetToken | null) => { clerkGetToken = fn; };

export const getAuthToken = async (): Promise<string | null> =>
    clerkGetToken ? clerkGetToken() : null;
```

- [ ] **Step 2: Update `src/features/auth/ClerkAuthProvider.tsx`** (full new contents)

```tsx
import React, { useEffect } from 'react';
import { isClerkConfigured, CLERK_PUBLISHABLE_KEY } from '../../lib/clerk';
import { ClerkProvider, useAuth as useClerkAuth } from '@clerk/clerk-react';
import { registerGetToken } from './tokenBridge';

const TokenBridge = () => {
    const { getToken } = useClerkAuth();
    useEffect(() => {
        registerGetToken(getToken);
        return () => registerGetToken(null);
    }, [getToken]);
    return null;
};

export const ClerkAuthProvider = ({ children }: { children: React.ReactNode }) => {
    if (!isClerkConfigured) {
        return <>{children}</>;
    }

    return (
        <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY}>
            <TokenBridge />
            {children}
        </ClerkProvider>
    );
};
```

- [ ] **Step 3: Update `src/stores/EventSocketContext.tsx`**

Replace the imports and the connection `useEffect` (lines 1-58) with:

```tsx
import React, { createContext, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuth } from '../features/auth/hooks/useAuth';
import { getAuthToken } from '../features/auth/tokenBridge';
import { isClerkConfigured } from '../lib/clerk';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';
```

(keep the `SocketContextType` interface and context declaration as-is), then:

```tsx
  useEffect(() => {
    if (!user) return; // no socket until authenticated

    const newSocket = io(SOCKET_URL, {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      withCredentials: true,
      // Called on every (re)connect attempt — token stays fresh.
      auth: (cb) => {
        if (isClerkConfigured) {
          getAuthToken().then((token) => cb({ token }));
        } else {
          cb({ devUser: { id: user.id, name: user.name } });
        }
      },
    });

    newSocket.on('connect', () => {
      console.log('Socket connected:', newSocket.id);
      setIsConnected(true);
    });

    newSocket.on('disconnect', () => {
      console.log('Socket disconnected');
      setIsConnected(false);
    });

    newSocket.on('connect_error', (err) => {
      console.warn('Socket connection failed:', err.message);
    });

    setSocket(newSocket);
    newSocket.connect();

    return () => {
      newSocket.close();
    };
  }, [user]);
```

- [ ] **Step 4: Drop identity from emit payloads in the same file**

Replace `getUserSessions`, `deleteSession`, `pauseRoom`, and `updateUserStatus` bodies:

```tsx
  const getUserSessions = () => {
    if (socket && isConnected) socket.emit('get-user-rooms');
  };

  const deleteSession = (roomId: string) => {
    if (socket && isConnected) socket.emit('delete-room', { roomId });
  };

  const pauseRoom = (roomId: string) => {
    if (socket && isConnected) socket.emit('pause-room', { roomId });
  };

  const updateUserStatus = (roomId: string, status: 'active' | 'away') => {
    if (socket && isConnected) socket.emit('user:status-change', { roomId, status });
  };
```

- [ ] **Step 5: Verify the frontend builds**

Run: `npm run build`
Expected: build succeeds

- [ ] **Step 6: Commit**

```bash
git add src/features/auth/tokenBridge.ts src/features/auth/ClerkAuthProvider.tsx src/stores/EventSocketContext.tsx
git commit -m "feat(client): authenticated socket handshake via Clerk token bridge"
```

---

### Task 11: Hocuspocus token + collab-ready gate

**Files:**
- Modify: `src/features/workspace/collaboration/useCollaboration.ts`
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

- [ ] **Step 1: Update `useCollaboration.ts`** (full new contents)

```ts
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { HOCUSPOCUS_URL, isHocuspocusConfigured } from '../../../lib/hocuspocus';
import { getAuthToken } from '../../auth/tokenBridge';
import { isClerkConfigured } from '../../../lib/clerk';

interface CollaborationState {
    ydoc: Y.Doc;
    provider: HocuspocusProvider | null;
    isConnected: boolean;
}

// `enabled` gates the provider: it must not connect until join-room has
// registered the user (the server rejects non-members).
export function useCollaboration(roomId: string, userId: string | undefined, enabled: boolean): CollaborationState {
    const ydocRef = useRef<Y.Doc>(new Y.Doc());
    const providerRef = useRef<HocuspocusProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);

    useEffect(() => {
        if (!enabled || !userId) return;
        const ydoc = ydocRef.current;
        let provider: HocuspocusProvider | null = null;

        if (isHocuspocusConfigured && HOCUSPOCUS_URL) {
            provider = new HocuspocusProvider({
                url: HOCUSPOCUS_URL,
                name: roomId,
                document: ydoc,
                token: async () => {
                    if (isClerkConfigured) return (await getAuthToken()) || '';
                    return `dev:${userId}`;
                },
                onConnect: () => setIsConnected(true),
                onDisconnect: () => setIsConnected(false),
            });
            providerRef.current = provider;
        } else {
            setIsConnected(true);
        }

        return () => {
            provider?.destroy();
            providerRef.current = null;
            setIsConnected(false);
        };
    }, [roomId, userId, enabled]);

    // Destroy the doc only on unmount/room change — not when `enabled` flips.
    useEffect(() => {
        return () => {
            ydocRef.current.destroy();
            ydocRef.current = new Y.Doc();
        };
    }, [roomId]);

    return {
        ydoc: ydocRef.current,
        provider: providerRef.current,
        isConnected,
    };
}
```

Note: the old version also spun up `yjs-sync.worker.ts`; that worker ref is dropped here — verify with `Grep "yjs-sync"` whether anything else imports it; if not, delete `src/lib/workers/yjs-sync.worker.ts` too.

- [ ] **Step 2: Update `WorkspaceLayout.tsx` — collab gate**

Add state near the other state declarations (around line 44):

```tsx
    const [collabReady, setCollabReady] = useState(false);
```

Replace line 113:

```tsx
    const { ydoc, provider } = useCollaboration(roomId, user?.id, collabReady);
```

In `onRoomState` (line 182), after `if (initialParticipants) setParticipants(initialParticipants);` add:

```tsx
            setCollabReady(true);
```

- [ ] **Step 3: Update presence emit (line 138)** — drop `userId`:

```tsx
            socket.emit('user:presence-update', { roomId, activeTab });
```

- [ ] **Step 4: Build**

Run: `npm run build`
Expected: success

- [ ] **Step 5: Commit**

```bash
git add src/features/workspace/collaboration/useCollaboration.ts src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat(client): authenticated hocuspocus provider gated on room membership"
```

---

### Task 12: Run code via authenticated socket; delete client Piston

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`
- Delete: `src/lib/piston.ts`, `src/lib/workers/piston.worker.ts`

- [ ] **Step 1: Remove the Piston import (line 16)**

Delete: `import { executeCode } from '../../lib/piston';`

- [ ] **Step 2: Replace `handleRunCode` (lines 312-331)**

```tsx
    const handleRunCode = async (targetFile: FileNode | null | undefined) => {
        if (!targetFile || targetFile.type === 'folder') return;
        if (!socket || !isConnected) {
            emitLine('stderr', 'Not connected to the server.');
            return;
        }
        setIsRunning(true);
        if (!isConsoleOpen) setIsConsoleOpen(true);
        setTerminalOutput([]);
        const config = LANGUAGE_MAP[currentLanguage] || LANGUAGE_MAP['javascript'];
        const startTime = performance.now();

        if (executionMeta) emitLine('system', `[Running] ${targetFile.name}...`);

        // Yjs is the source of truth for content; tree content is a legacy fallback.
        const code = getYText(targetFile.id).toString() || targetFile.content || '';

        const result = await new Promise<{ stdout: string; stderr: string; exitCode: number }>((resolve) => {
            const timeout = setTimeout(() => resolve({ stdout: '', stderr: 'Execution timed out after 35 seconds.', exitCode: 1 }), 35000);
            socket.emit('execute-code', { roomId, language: config.piston, code }, (res: { stdout: string; stderr: string; exitCode: number }) => {
                clearTimeout(timeout);
                resolve(res);
            });
        });
        const duration = ((performance.now() - startTime) / 1000).toFixed(3);

        if (result.stdout) emitLine('stdout', result.stdout);
        if (result.stderr) emitLine('stderr', cleanPistonOutput(result.stderr));
        if (!result.stdout && !result.stderr) emitLine('info', 'Program finished with no output.');
        if (executionMeta) emitLine('system', `[Done] exited in ${duration}s`);

        setIsRunning(false);
    };
```

- [ ] **Step 3: Fix the Download action (lines 355-361)** — content now lives in the Y.Doc:

```tsx
        } else if (action === 'Download') {
            const file = findNode(files, fileId);
            if (file && file.type === 'file') {
                const blob = new Blob([getYText(fileId).toString() || file.content || ''], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
            }
        }
```

- [ ] **Step 4: Update the runtime banner (line 289)**

```tsx
    useEffect(() => { setTerminalOutput([{ type: 'info', text: `Runtime ready (${currentLanguage}).` }]); }, [currentLanguage]);
```

- [ ] **Step 5: Delete the client Piston files**

```bash
git rm src/lib/piston.ts src/lib/workers/piston.worker.ts
```

Then run `npx vite build` — expected: success, and `Grep "emkc.org" dist/` finds nothing.

- [ ] **Step 6: Commit**

```bash
git add src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat(client): run code through authenticated socket; remove browser Piston path"
```

---

### Task 13: Environment files

**Files:**
- Create: `.env.example`
- Modify: `.env` (local only, not committed)

- [ ] **Step 1: Create `.env.example`**

```bash
# ── Dev Mode ──────────────────────────────────────────────────────────────
# true = no Clerk needed; client sends a dev- prefixed user, server accepts it.
# NEVER set DEV_MODE=true in production.
VITE_DEV_MODE=true
DEV_MODE=true

# ── Clerk Authentication ─────────────────────────────────────────────────
VITE_CLERK_PUBLISHABLE_KEY=
CLERK_SECRET_KEY=

# ── Server ───────────────────────────────────────────────────────────────
PORT=3001
ALLOWED_ORIGINS=http://localhost:3000

# ── Client → Server URLs ─────────────────────────────────────────────────
VITE_SOCKET_URL=http://localhost:3001
VITE_HOCUSPOCUS_URL=ws://localhost:3001/collaboration

# ── Upstash Redis (REST) — leave empty to use the in-memory store ───────
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=

# ── Supabase ─────────────────────────────────────────────────────────────
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# ── Code execution (server-side; replaced by Judge0 in Phase 2) ─────────
PISTON_API_URL=https://emkc.org/api/v2/piston
```

- [ ] **Step 2: Update local `.env`** (manual, not committed): add `DEV_MODE`, `ALLOWED_ORIGINS`, `VITE_SOCKET_URL`, `VITE_HOCUSPOCUS_URL`, `PISTON_API_URL`; remove `VITE_PISTON_API_URL`, `HOCUSPOCUS_SECRET`, `GEMINI_API_KEY` (key should be revoked — it shipped in client bundles).

- [ ] **Step 3: Update `server/services/piston.ts:14`** — env var rename:

```ts
const PISTON_API_URL = process.env.PISTON_API_URL || 'https://emkc.org/api/v2/piston';
```

- [ ] **Step 4: Commit**

```bash
git add .env.example server/services/piston.ts
git commit -m "chore: document env vars in .env.example; rename server piston env var"
```

---

### Task 14: Smoke test + full verification

**Files:**
- Create: `scripts/smoke-socket.mjs`

- [ ] **Step 1: Create `scripts/smoke-socket.mjs`**

```js
// Verifies the auth gate: unauthenticated sockets rejected, dev sockets accepted.
// Usage: server must be running with DEV_MODE=true.
import { io } from 'socket.io-client';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };

// 1. No credentials → rejected
const anon = io(URL, { transports: ['websocket'] });
const anonResult = await new Promise((resolve) => {
    anon.on('connect', () => resolve('connected'));
    anon.on('connect_error', (err) => resolve(err.message));
    setTimeout(() => resolve('timeout'), 5000);
});
anon.close();
if (anonResult !== 'unauthorized') fail(`anonymous socket got "${anonResult}", expected "unauthorized"`);
console.log('PASS: anonymous connection rejected');

// 2. Dev credentials → accepted (DEV_MODE=true)
const dev = io(URL, { transports: ['websocket'], auth: { devUser: { id: 'dev-smoke', name: 'Smoke' } } });
const devResult = await new Promise((resolve) => {
    dev.on('connect', () => resolve('connected'));
    dev.on('connect_error', (err) => resolve(err.message));
    setTimeout(() => resolve('timeout'), 5000);
});
if (devResult !== 'connected') { dev.close(); fail(`dev socket got "${devResult}", expected "connected"`); }
console.log('PASS: dev-mode connection accepted');

// 3. Non-host delete-room must not end the session
dev.emit('join-room', { roomId: 'smoke-room', user: { name: 'Smoke' }, config: { language: 'javascript', name: 'Smoke', type: 'Collab' } });
await new Promise((r) => setTimeout(r, 500));

const attacker = io(URL, { transports: ['websocket'], auth: { devUser: { id: 'dev-attacker', name: 'Attacker' } } });
await new Promise((resolve) => { attacker.on('connect', resolve); setTimeout(resolve, 3000); });
let sessionEnded = false;
dev.on('session-ended', () => { sessionEnded = true; });
attacker.emit('delete-room', { roomId: 'smoke-room' });
await new Promise((r) => setTimeout(r, 1000));
if (sessionEnded) fail('non-host delete-room ended the session');
console.log('PASS: non-host delete-room had no effect');

dev.close(); attacker.close();
console.log('All smoke checks passed.');
process.exit(0);
```

- [ ] **Step 2: Run the smoke test**

Shell 1 (PowerShell): `$env:DEV_MODE='true'; npx tsx server/index.ts`
Shell 2: `node scripts/smoke-socket.mjs`
Expected: three PASS lines + "All smoke checks passed."

- [ ] **Step 3: Run everything**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: all tests pass, typecheck clean, build succeeds

- [ ] **Step 4: Manual two-browser checklist** (with `npm run dev` + server running, `VITE_DEV_MODE=true`)

1. Two browser windows, two dev users, same room → both see each other in participants.
2. Both type in the same file simultaneously → both converge, no lost keystrokes.
3. Restart the server → rejoin room → file content is restored (Y.Doc persistence).
4. Run code → output appears in both terminals; spam Run 6+ times fast → rate-limit message.
5. Non-host opens user menu → "Leave Session" → host's room is NOT ended.

- [ ] **Step 5: Commit**

```bash
git add scripts/smoke-socket.mjs
git commit -m "test: socket auth smoke script"
```

---

## Acceptance criteria traceability (from spec)

| Spec criterion | Covered by |
|---|---|
| 1. Unauthenticated socket rejected | Task 4, 9, 14 (smoke) |
| 2. Unauthenticated/non-member Hocuspocus rejected | Task 8, 11 |
| 3. Non-host delete/kick has no effect | Task 7, 14 (smoke) |
| 4. Upstash actually used when configured | Task 6 |
| 5. `file:update` gone; concurrent edits safe | Task 7 (no handler), 8 (persistence), 11 |
| 6. No browser → emkc.org; runs rate-limited via socket | Task 7, 12 |
| 7. Structured logging, no empty catches | Tasks 2, 7, 8, 9 |
