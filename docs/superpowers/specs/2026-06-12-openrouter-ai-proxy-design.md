# Phase 3: OpenRouter AI Proxy — Design

Date: 2026-06-12
Status: Approved (scope locked in `2026-06-11-roadmap.md`)

## Goal

All AI features run through a Clerk-authenticated server-side proxy backed by OpenRouter's free
models. No AI key ever reaches the browser (the Gemini `define` leak in `vite.config.ts` is
removed). Features: streaming chat with code context, explain/fix selected code, one-click
error explanation on failed runs, and inline completions (off by default, per-user toggle).

## Non-goals

- Mock interviews (later phase; becomes another route on this proxy).
- Conversation persistence (chat history is in-memory per session).
- Paid models, BYOK, embeddings.

## Design

### 1. AI provider abstraction (`server/ai/provider.ts`)

Mirrors the executor pattern:

```ts
interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string; }
interface AIProvider {
    complete(messages: ChatMessage[], opts: { maxTokens?: number; model?: string }): Promise<string>;
    stream(messages: ChatMessage[], opts: { maxTokens?: number }, onDelta: (text: string) => void): Promise<void>;
}
```

- `OpenRouterProvider` — used when `OPENROUTER_API_KEY` is set.
- `MockAIProvider` — canned responses, keeps offline dev working (same philosophy as `MockExecutor`).
- Factory `createAIProvider()`.

### 2. OpenRouter client behavior

- Endpoint: `POST https://openrouter.ai/api/v1/chat/completions` with `Authorization: Bearer`,
  plus `HTTP-Referer`/`X-Title` headers (OpenRouter attribution conventions).
- **Model fallback:** `AI_MODELS` env, comma-separated, default `openrouter/free` (OpenRouter's
  auto-router over available free models). On 404/429/5xx from one model, try the next; the
  fallback chain is unit-tested. Completions use `AI_COMPLETION_MODEL` (default also
  `openrouter/free`) with `max_tokens` ≈ 64 and no fallback chain (fail fast — a slow completion
  is a useless completion).
- **Streaming:** OpenRouter SSE (`stream: true`); the server parses `data:` lines and forwards
  plain text deltas to the HTTP response as SSE events. 60s overall timeout.
- Upstream free-tier limits (20/min, 50/day per OpenRouter account) are respected via our own
  per-user limits below; 429s surface as a friendly "AI is busy" message.

### 3. HTTP routes (`server/ai/routes.ts`, mounted at `/api/ai`)

All routes require auth: `Authorization: Bearer <Clerk token>` verified via the existing
`resolveIdentity`; in dev mode (`DEV_MODE=true`) the header `X-Dev-User: dev-<id>` is accepted.
Express JSON body parsing with a 256KB limit. Zod validation on every body.

| Route | Body | Response |
|---|---|---|
| `POST /api/ai/chat` | `{ messages: [{role,content}], context?: { language, code } }` | SSE stream of `data: {"delta": "..."}` events, `data: [DONE]` at end |
| `POST /api/ai/action` | `{ action: 'explain'\|'fix', code, language }` | `{ text }` |
| `POST /api/ai/explain-error` | `{ code, stderr, language }` | `{ text }` |
| `POST /api/ai/complete` | `{ prefix, suffix?, language }` | `{ completion }` |

Prompts are server-side templates (system prompts live in `server/ai/prompts.ts`); chat context
code is truncated to 8K chars, completion prefix to the last 2K / suffix to the next 500.

### 4. Quotas and rate limits

- `consumeDailyQuota` gains a `scope` parameter (`quota:{scope}:{userId}:{date}`); existing
  exec usage becomes scope `exec` (keys unchanged in shape).
- Chat/action/explain-error share scope `ai` with `AI_DAILY_LIMIT` (default 40 — headroom under
  OpenRouter's 50/day free account cap).
- Completions get scope `ai-complete` with `AI_COMPLETE_DAILY_LIMIT` (default 200) since they're
  cheap and frequent; plus a 20/min token bucket per user across all AI routes.
- Quota exhaustion returns HTTP 429 with `{ error }`; the client renders it inline.

### 5. Client (`src/lib/ai.ts` + feature wiring)

- `src/lib/ai.ts`: thin client over the proxy — `chatStream()` (fetch + ReadableStream SSE
  parsing with an `onDelta` callback), `runAction()`, `explainError()`, `getCompletion()`.
  Base URL = `VITE_SOCKET_URL`; auth header from the existing token bridge (or `X-Dev-User`).
- **AIChatPanel**: replaces the `setTimeout` mock with real streaming (deltas append to the last
  message). Sends the active file's language + content as context. Existing tier-gating UI stays.
- **Explain/fix selection**: `CodeMirrorEditor` gains an `onSelectionChange` callback; the
  workspace tracks the current selection, and the AI panel shows "Explain selection" / "Fix
  selection" buttons when a selection exists. Results stream into the chat panel.
- **Error explanation**: after a run with `exitCode !== 0`, the terminal shows an
  "Explain this error" affordance; clicking opens the AI panel and streams an explanation fed
  with the code + stderr.
- **Inline completions**: a custom CodeMirror extension (ghost-text widget decoration):
  ~800ms idle debounce → `getCompletion()` → ghost text after the cursor; Tab accepts, any edit
  or Escape dismisses. **Off by default**; toggled in WorkspaceSettings, persisted in
  localStorage. The extension is only attached when enabled.

### 6. Removal of the Gemini leak

`vite.config.ts` loses the entire `define` block (verified: nothing in `src/` reads
`process.env.API_KEY`/`GEMINI_API_KEY`). `.env.example` gains the AI section.

### 7. Environment

```
OPENROUTER_API_KEY=            # empty → MockAIProvider (offline dev)
AI_MODELS=openrouter/free      # comma-separated fallback chain
AI_COMPLETION_MODEL=openrouter/free
AI_DAILY_LIMIT=40
AI_COMPLETE_DAILY_LIMIT=200
```

## Error handling

- Missing/invalid auth → 401 `{ error: 'unauthorized' }`.
- Quota/rate limit → 429 with a human-readable message the panels render.
- All models in the fallback chain failing → 502 `{ error: 'AI is busy — try again shortly.' }`;
  for chat, an SSE `data: {"error": ...}` event before close.
- Completion failures are silent client-side (no ghost text is the correct UX).

## Testing

- TDD: quota scope keys; OpenRouter fallback chain (fetch stubbed: first model 429 → second
  succeeds); SSE line parsing (server-side parser is a pure function); prompt builders.
- Auth middleware: 401 without token, dev-header path in dev mode.
- Manual: chat round-trip with a real key; mock mode without a key; completions toggle.

## Acceptance criteria

1. Production client bundle contains no AI key and no `process.env.API_KEY` define.
2. `/api/ai/*` without a valid token → 401; with dev header in dev mode → 200.
3. Chat streams real tokens into the panel (or mock text without a key).
4. Selection explain/fix and run-error explanation deliver results into the chat panel.
5. Completions ghost text appears only when the toggle is on, Tab accepts.
6. Per-user daily quotas enforced per scope; 429s render friendly messages.
7. All tests pass; typecheck clean; build green.
