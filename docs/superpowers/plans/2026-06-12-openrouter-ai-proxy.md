# Phase 3: OpenRouter AI Proxy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Server-side OpenRouter proxy (`/api/ai/*`) with Clerk auth, per-scope daily quotas, model fallback, and SSE streaming; client wiring for streaming chat, selection explain/fix, run-error explanation, and toggleable ghost-text completions. Gemini `define` removed from `vite.config.ts`.

**Architecture:** `server/ai/` mirrors the executor pattern — `provider.ts` (interface + mock + factory), `openrouter.ts` (driver with fallback + SSE parsing), `prompts.ts` (templates), `routes.ts` (Express router). Client gets `src/lib/ai.ts` (SSE-parsing fetch client) and a custom CodeMirror ghost-text extension.

**Spec:** `docs/superpowers/specs/2026-06-12-openrouter-ai-proxy-design.md`

---

### Task 1: Quota scopes (TDD)

**Files:** `server/lib/quota.ts`, `server/__tests__/quota.test.ts`, `server/rooms.ts`

- [ ] Update tests: `quotaKey('exec', 'u1')` → `/^quota:exec:u1:\d{4}-\d{2}-\d{2}$/`; add a test that different scopes track independently. Run → FAIL.
- [ ] Change signatures: `quotaKey(scope: string, userId: string)`; `consumeDailyQuota(store, scope, userId, limit)`. Update the `rooms.ts` call to `consumeDailyQuota(store, 'exec', userId, EXEC_DAILY_LIMIT)`.
- [ ] Run quota + all tests → PASS. Commit `refactor(server): scoped daily quotas`.

### Task 2: Prompts (`server/ai/prompts.ts`, new — no test needed, pure data)

```ts
import type { ChatMessage } from './provider';

const SYSTEM = 'You are CodeCollab AI, a concise pair-programming assistant inside a collaborative code editor. Prefer short, direct answers with code blocks when useful.';

export function chatMessages(history: ChatMessage[], context?: { language: string; code: string }): ChatMessage[] {
    const sys = context?.code
        ? `${SYSTEM}\n\nThe user is editing this ${context.language} file:\n\`\`\`${context.language}\n${context.code.slice(0, 8000)}\n\`\`\``
        : SYSTEM;
    return [{ role: 'system', content: sys }, ...history.slice(-12)];
}

export function actionMessages(action: 'explain' | 'fix', code: string, language: string): ChatMessage[] {
    const task = action === 'explain'
        ? 'Explain what this code does, briefly and clearly.'
        : 'Find and fix any bugs in this code. Show the corrected code and a one-line summary of each fix.';
    return [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `${task}\n\`\`\`${language}\n${code.slice(0, 8000)}\n\`\`\`` },
    ];
}

export function errorMessages(code: string, stderr: string, language: string): ChatMessage[] {
    return [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: `This ${language} code failed. Explain the error in plain terms and how to fix it.\n\nCode:\n\`\`\`${language}\n${code.slice(0, 6000)}\n\`\`\`\n\nError output:\n\`\`\`\n${stderr.slice(0, 2000)}\n\`\`\`` },
    ];
}

export function completionMessages(prefix: string, suffix: string, language: string): ChatMessage[] {
    return [
        { role: 'system', content: `Complete the ${language} code at the cursor. Reply with ONLY the inserted text — no explanation, no markdown fences, no repetition of existing code.` },
        { role: 'user', content: `${prefix.slice(-2000)}<CURSOR>${suffix.slice(0, 500)}` },
    ];
}
```

Commit `feat(server): AI prompt templates`.

### Task 3: Provider + OpenRouter driver (TDD)

**Files:** `server/ai/provider.ts`, `server/ai/openrouter.ts`, `server/__tests__/openrouter.test.ts`

- [ ] Failing tests: `parseSSELine` (`data: {json with delta}` → text; `data: [DONE]` → null; non-data lines → null); fallback chain (first model 429 → second succeeds; all fail → throws); `MockAIProvider.complete` contains `[Mock AI]`; `createAIProvider` returns mock without `OPENROUTER_API_KEY`.

`server/ai/provider.ts`:

```ts
import { logger } from '../lib/logger';
import { OpenRouterProvider } from './openrouter';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }
export interface CompleteOpts { maxTokens?: number; model?: string; }

export interface AIProvider {
    complete(messages: ChatMessage[], opts?: CompleteOpts): Promise<string>;
    stream(messages: ChatMessage[], opts: CompleteOpts, onDelta: (text: string) => void): Promise<void>;
}

export class MockAIProvider implements AIProvider {
    async complete(): Promise<string> {
        return '[Mock AI] Configure OPENROUTER_API_KEY for real responses. Meanwhile: have you tried turning it off and on again?';
    }
    async stream(_m: ChatMessage[], _o: CompleteOpts, onDelta: (text: string) => void): Promise<void> {
        const words = '[Mock AI] Configure OPENROUTER_API_KEY for real responses. This is a simulated streaming reply. '.split(' ');
        for (const w of words) { onDelta(w + ' '); await new Promise((r) => setTimeout(r, 40)); }
    }
}

export function createAIProvider(): AIProvider {
    if (process.env.OPENROUTER_API_KEY) {
        const models = (process.env.AI_MODELS || 'openrouter/free').split(',').map((m) => m.trim()).filter(Boolean);
        logger.info({ models }, 'using OpenRouter AI provider');
        return new OpenRouterProvider({ apiKey: process.env.OPENROUTER_API_KEY, models });
    }
    logger.info('using Mock AI provider (no OPENROUTER_API_KEY)');
    return new MockAIProvider();
}
```

`server/ai/openrouter.ts`:

```ts
import { logger } from '../lib/logger';
import type { AIProvider, ChatMessage, CompleteOpts } from './provider';

const API_URL = 'https://openrouter.ai/api/v1/chat/completions';

// Parses one OpenRouter SSE line; returns the text delta, or null for non-delta lines.
export function parseSSELine(line: string): string | null {
    if (!line.startsWith('data: ')) return null;
    const data = line.slice(6).trim();
    if (data === '[DONE]') return null;
    try {
        const json = JSON.parse(data);
        return json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content ?? null;
    } catch { return null; }
}

export interface OpenRouterConfig { apiKey: string; models: string[]; }

export class OpenRouterProvider implements AIProvider {
    constructor(private config: OpenRouterConfig) {}

    private headers(): Record<string, string> {
        return {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.config.apiKey}`,
            'HTTP-Referer': 'https://codecollab.dev',
            'X-Title': 'CodeCollab',
        };
    }

    // Tries each model in the chain until one accepts the request.
    private async request(messages: ChatMessage[], opts: CompleteOpts, stream: boolean): Promise<Response> {
        const models = opts.model ? [opts.model] : this.config.models;
        let lastStatus = 0;
        for (const model of models) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 60_000);
            try {
                const response = await fetch(API_URL, {
                    method: 'POST',
                    headers: this.headers(),
                    body: JSON.stringify({ model, messages, stream, max_tokens: opts.maxTokens ?? 1024 }),
                    signal: controller.signal,
                });
                if (response.ok) { clearTimeout(timeout); return response; }
                lastStatus = response.status;
                logger.warn({ model, status: response.status }, 'openrouter model failed, trying next');
            } catch (err) {
                logger.warn({ model, err: (err as Error).message }, 'openrouter request error, trying next');
            } finally {
                if (stream === false) clearTimeout(timeout); // streamed responses keep reading past this scope
            }
        }
        throw new Error(`All AI models unavailable (last status ${lastStatus})`);
    }

    async complete(messages: ChatMessage[], opts: CompleteOpts = {}): Promise<string> {
        const response = await this.request(messages, opts, false);
        const json = await response.json() as { choices?: { message?: { content?: string } }[] };
        return json.choices?.[0]?.message?.content ?? '';
    }

    async stream(messages: ChatMessage[], opts: CompleteOpts, onDelta: (text: string) => void): Promise<void> {
        const response = await this.request(messages, opts, true);
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
                const delta = parseSSELine(line);
                if (delta) onDelta(delta);
            }
        }
    }
}
```

Run → PASS. Commit `feat(server): OpenRouter provider with model fallback and mock`.

### Task 4: HTTP auth + AI routes

**Files:** `server/auth.ts` (add), `server/ai/routes.ts` (new), `server/index.ts`, `vite.config.ts`, `.env.example`, `.env`

- [ ] Add to `server/auth.ts`:

```ts
import type { Request, Response, NextFunction } from 'express';

// Express middleware: Bearer Clerk token, or X-Dev-User header in dev mode.
export async function authenticateRequest(req: Request, res: Response, next: NextFunction) {
    try {
        const devHeader = req.header('X-Dev-User');
        const bearer = req.header('Authorization')?.replace(/^Bearer\s+/i, '');
        const identity = await resolveIdentity({ token: bearer, devUser: devHeader ? { id: devHeader } : undefined });
        (req as Request & { userId?: string }).userId = identity.userId;
        next();
    } catch (err) {
        logger.warn({ reason: (err as Error).message }, 'http auth rejected');
        res.status(401).json({ error: 'unauthorized' });
    }
}
```

- [ ] `server/ai/routes.ts` (complete file):

```ts
import express, { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import type { Store } from '../services/redis';
import type { AIProvider } from './provider';
import { chatMessages, actionMessages, errorMessages, completionMessages } from './prompts';
import { authenticateRequest } from '../auth';
import { consumeDailyQuota } from '../lib/quota';
import { TokenBucket } from '../lib/rateLimit';
import { logger } from '../lib/logger';

const AI_DAILY_LIMIT = Number(process.env.AI_DAILY_LIMIT) || 40;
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

export function createAIRouter(store: Store, provider: AIProvider): Router {
    const router = Router();
    const bucket = new TokenBucket(20, 20 / 60); // OpenRouter free tier is 20/min
    router.use(express.json({ limit: '256kb' }));
    router.use(authenticateRequest);

    const userId = (req: Request) => (req as Request & { userId: string }).userId;

    const guard = async (req: Request, res: Response, scope: string, limit: number): Promise<boolean> => {
        const uid = userId(req);
        if (!bucket.tryRemove(uid)) { res.status(429).json({ error: 'Slow down — AI rate limit is 20 requests/minute.' }); return false; }
        if (!(await consumeDailyQuota(store, scope, uid, limit))) {
            res.status(429).json({ error: `Daily AI quota reached. Resets at midnight UTC.` });
            return false;
        }
        return true;
    };

    router.post('/chat', async (req, res) => {
        const parsed = bodies.chat.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!(await guard(req, res, 'ai', AI_DAILY_LIMIT))) return;
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();
        try {
            await provider.stream(chatMessages(parsed.data.messages, parsed.data.context), { maxTokens: 1024 },
                (delta) => res.write(`data: ${JSON.stringify({ delta })}\n\n`));
        } catch (err) {
            logger.error({ err }, 'ai chat stream failed');
            res.write(`data: ${JSON.stringify({ error: 'AI is busy — try again shortly.' })}\n\n`);
        }
        res.write('data: [DONE]\n\n');
        res.end();
    });

    const jsonRoute = (schema: z.ZodTypeAny, build: (data: never) => ReturnType<typeof actionMessages>) =>
        async (req: Request, res: Response) => {
            const parsed = schema.safeParse(req.body);
            if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
            if (!(await guard(req, res, 'ai', AI_DAILY_LIMIT))) return;
            try {
                res.json({ text: await provider.complete(build(parsed.data as never), { maxTokens: 1024 }) });
            } catch (err) {
                logger.error({ err }, 'ai request failed');
                res.status(502).json({ error: 'AI is busy — try again shortly.' });
            }
        };

    router.post('/action', jsonRoute(bodies.action, (d: z.infer<typeof bodies.action>) => actionMessages(d.action, d.code, d.language)));
    router.post('/explain-error', jsonRoute(bodies.explainError, (d: z.infer<typeof bodies.explainError>) => errorMessages(d.code, d.stderr, d.language)));

    router.post('/complete', async (req, res) => {
        const parsed = bodies.complete.safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'invalid request' }); return; }
        if (!(await guard(req, res, 'ai-complete', AI_COMPLETE_DAILY_LIMIT))) return;
        try {
            const completion = await provider.complete(
                completionMessages(parsed.data.prefix, parsed.data.suffix ?? '', parsed.data.language),
                { maxTokens: 64, model: AI_COMPLETION_MODEL });
            res.json({ completion: completion.replace(/^```[\w]*\n?|```$/g, '') });
        } catch {
            res.json({ completion: '' }); // silent failure is correct UX for ghost text
        }
    });

    return router;
}
```

- [ ] `server/index.ts`: `import { createAIRouter } from './ai/routes';` + `import { createAIProvider } from './ai/provider';`, then after executor creation: `app.use('/api/ai', createAIRouter(store, createAIProvider()));`
- [ ] `vite.config.ts`: delete the whole `define` block and the now-unused `loadEnv` import/call.
- [ ] `.env.example` + `.env`: add the AI section from the spec (key empty by default).
- [ ] Verify: boot server (`DEV_MODE=true`), `curl -X POST http://localhost:3001/api/ai/action` → 401; with `-H "X-Dev-User: dev-x"` and valid body → mock text. Commit `feat(server): authenticated AI proxy routes`.

### Task 5: Client AI lib (`src/lib/ai.ts`, new)

```ts
import { getAuthToken } from '../features/auth/tokenBridge';
import { isClerkConfigured } from './clerk';

const BASE = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';

async function authHeaders(): Promise<Record<string, string>> {
    if (isClerkConfigured) {
        const token = await getAuthToken();
        return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` };
    }
    let devId = 'dev-anonymous';
    try { devId = JSON.parse(localStorage.getItem('codecollab_auth') || '{}').id || devId; } catch { /* fall through */ }
    return { 'Content-Type': 'application/json', 'X-Dev-User': devId };
}

async function post(path: string, body: unknown): Promise<Response> {
    const response = await fetch(`${BASE}/api/ai/${path}`, {
        method: 'POST', headers: await authHeaders(), body: JSON.stringify(body),
    });
    if (!response.ok) {
        const msg = (await response.json().catch(() => null))?.error || `AI request failed (${response.status})`;
        throw new Error(msg);
    }
    return response;
}

export interface AIMessage { role: 'user' | 'assistant'; content: string; }

export async function chatStream(
    messages: AIMessage[],
    context: { language: string; code: string } | undefined,
    onDelta: (text: string) => void,
): Promise<void> {
    const response = await post('chat', { messages, context });
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const data = line.slice(6).trim();
            if (data === '[DONE]') return;
            try {
                const json = JSON.parse(data);
                if (json.error) throw new Error(json.error);
                if (json.delta) onDelta(json.delta);
            } catch (err) { if (err instanceof Error && err.message !== data) throw err; }
        }
    }
}

export const runAction = async (action: 'explain' | 'fix', code: string, language: string): Promise<string> =>
    (await (await post('action', { action, code, language })).json()).text;

export const explainError = async (code: string, stderr: string, language: string): Promise<string> =>
    (await (await post('explain-error', { code, stderr, language })).json()).text;

export const getCompletion = async (prefix: string, suffix: string, language: string): Promise<string> => {
    try { return (await (await post('complete', { prefix, suffix, language })).json()).completion || ''; }
    catch { return ''; }
};
```

Commit `feat(client): AI proxy client with SSE streaming`.

### Task 6: Streaming chat panel + selection actions + error explanation

**Files:** `src/features/workspace/panels/AIChatPanel.tsx`, `src/features/workspace/editor/CodeMirrorEditor.tsx`, `src/features/workspace/WorkspaceLayout.tsx`, `src/features/workspace/panels/TerminalPanel.tsx`

- [ ] `CodeMirrorEditor`: add `onSelectionChange?: (selectedText: string) => void` prop (ref-synced like `onCursorChange`); attach an always-on update listener reporting cursor (existing logic moved here so it also works in Yjs mode) and selection text; keep the `docChanged → onChange` listener standalone-mode-only. Wrap `extraExtensions` in a new `Compartment` and reconfigure on change (enables runtime completion toggling).
- [ ] `AIChatPanel`: new props `getContext: () => { language: string; code: string }`, `selection: string`, `request: { id: number; kind: 'explain-error'; code: string; stderr: string; language: string } | null`. Replace the mock `handleSend` with `chatStream` (append empty assistant message, append deltas as they arrive, render error text on throw). When `selection` is non-empty show "Explain selection" / "Fix selection" buttons above the input → `runAction` → append result as an assistant message. `useEffect` on `request?.id` → `explainError(...)` → append result.
- [ ] `WorkspaceLayout`: track `selection` (from active editor), `aiRequest` state, and `lastFailedRun` (`{ code, stderr }` recorded when a run's `exitCode !== 0`). After a failed run, pass `onExplainError` into `TerminalPanel`; clicking opens the AI panel and sets `aiRequest`. Pass `getContext` (active file language + Y.Doc content) into `AIChatPanel`.
- [ ] `TerminalPanel`: accept optional `onExplainError?: () => void`; when set, render a small "✨ Explain this error" button in the toolbar row.
- [ ] Build + manual check in dev mode (mock provider streams fake text). Commit `feat(client): real AI chat, selection actions, error explanation`.

### Task 7: Ghost-text inline completions

**Files:** `src/features/workspace/editor/inlineCompletion.ts` (new), `src/features/workspace/WorkspaceLayout.tsx`, `src/features/workspace/settings/WorkspaceSettings.tsx`

- [ ] New extension (complete file):

```ts
import { EditorView, Decoration, type DecorationSet, WidgetType, keymap } from '@codemirror/view';
import { StateField, StateEffect, Prec, type Extension } from '@codemirror/state';

class GhostWidget extends WidgetType {
    constructor(readonly text: string) { super(); }
    toDOM(): HTMLElement {
        const span = document.createElement('span');
        span.textContent = this.text;
        span.style.opacity = '0.4';
        span.style.fontStyle = 'italic';
        return span;
    }
}

const setGhost = StateEffect.define<{ text: string; pos: number } | null>();

const ghostField = StateField.define<DecorationSet>({
    create: () => Decoration.none,
    update(deco, tr) {
        for (const e of tr.effects) {
            if (e.is(setGhost)) {
                if (!e.value) return Decoration.none;
                return Decoration.set([Decoration.widget({ widget: new GhostWidget(e.value.text), side: 1 }).range(e.value.pos)]);
            }
        }
        if (tr.docChanged || tr.selection) return Decoration.none; // any edit/cursor move dismisses
        return deco;
    },
    provide: (f) => EditorView.decorations.from(f),
});

// Module-level so Tab can read the pending text without plumbing state.
const pending = new WeakMap<EditorView, string>();

export function inlineCompletion(fetcher: (prefix: string, suffix: string) => Promise<string>): Extension {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const trigger = EditorView.updateListener.of((update) => {
        if (!update.docChanged) return;
        pending.delete(update.view);
        if (timer) clearTimeout(timer);
        timer = setTimeout(async () => {
            const view = update.view;
            const pos = view.state.selection.main.head;
            const prefix = view.state.sliceDoc(Math.max(0, pos - 2000), pos);
            const suffix = view.state.sliceDoc(pos, Math.min(view.state.doc.length, pos + 500));
            const text = await fetcher(prefix, suffix);
            // Drop stale results: doc or cursor moved while we were fetching.
            if (!text || view.state.selection.main.head !== pos) return;
            pending.set(view, text);
            view.dispatch({ effects: setGhost.of({ text, pos }) });
        }, 800);
    });

    const accept = Prec.highest(keymap.of([
        {
            key: 'Tab',
            run: (view) => {
                const text = pending.get(view);
                if (!text) return false;
                pending.delete(view);
                const pos = view.state.selection.main.head;
                view.dispatch({ changes: { from: pos, insert: text }, selection: { anchor: pos + text.length }, effects: setGhost.of(null) });
                return true;
            },
        },
        { key: 'Escape', run: (view) => { if (!pending.has(view)) return false; pending.delete(view); view.dispatch({ effects: setGhost.of(null) }); return true; } },
    ]));

    return [ghostField, trigger, accept];
}
```

- [ ] `WorkspaceLayout`: `const [aiCompletions, setAiCompletions] = useLocalStorage('codecollab_ai_completions', false);` (hook exists in `src/hooks/`). When true, pass `extraExtensions={[inlineCompletion((p, s) => getCompletion(p, s, currentLanguage))]}` to the primary editor.
- [ ] `WorkspaceSettings`: add an "AI inline completions" toggle wired to those props (match the existing toggle row pattern in that file).
- [ ] Build; manual check (dev mode: ghost shows mock text after pause; Tab inserts). Commit `feat(client): toggleable AI ghost-text completions`.

### Task 8: Full verification

- [ ] `npx vitest run` all pass; `npx tsc --noEmit` clean; `npx vite build` green; built bundle contains no `GEMINI`/`process.env.API_KEY`.
- [ ] Boot server dev-mode: `/api/ai/action` 401 without auth; 200 mock with `X-Dev-User`; chat SSE streams mock deltas (curl `-N`).
- [ ] Manual two-minute pass in the browser (mock mode). Commit stragglers.

## Acceptance traceability

| Spec criterion | Task |
|---|---|
| 1. No AI key/define in bundle | 4, 8 |
| 2. 401 unauth / dev header works | 4, 8 |
| 3. Streaming chat | 3, 5, 6 |
| 4. Selection + error actions | 6 |
| 5. Completions toggle + Tab | 7 |
| 6. Scoped quotas + 429s | 1, 4 |
| 7. Green build/tests | 8 |
