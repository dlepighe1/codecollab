# CodeCollab MVP Rework — Design Spec

Date: 2026-07-04
Status: Approved (user-approved in brainstorming session)
Supersedes nothing; builds on `2026-06-11-roadmap.md` locked decisions and the Phase 1–3 work already merged/in-flight.

## Goal

Take CodeCollab from "phases 1–3 partially landed" to a **fully working, testable MVP** of a collaborative IDE: solo or multi-user coding in a shared CodeMirror editor plus a tldraw canvas, with working auth (dev + Clerk), a reliable file explorer, tiered editor intelligence, real code execution, AI file review via `@`-mentions, Supabase-backed user data keyed by Clerk IDs, and host-defined presence colors. Aggressive cleanup of dead code (Monaco, Upstash, legacy whiteboard, stale mocks).

The user commits all work themselves — no agent commits.

## Current state (verified 2026-07-04)

- Branch `feat/phase3-ai-proxy`; OpenRouter provider + prompts committed, `server/ai/routes.ts` and client wiring in progress.
- Execution: `CodeExecutor` abstraction with `Judge0Executor`, `PistonExecutor`, `MockExecutor`. Working tree defaults to **self-hosted Piston** (`docker/piston/`, cgroup-v2-friendly) because the public emkc API went whitelist-only (Feb 2026) and Judge0 CE needs cgroup v1, which local WSL2 lacks. Judge0 compose + VPS cloud-init exist (`docker/judge0/`).
- State: `Store` interface with `RedisStore` (self-hosted TCP Redis, default), `InMemoryStore`; `UpstashStore` is dead weight.
- `server/templates.ts` already holds per-language hello-world templates; `server/rooms.ts` already seeds `main.<ext>` on room creation.
- `src/lib/supabase.ts` is a stub (`supabase = null`); settings live in localStorage; presence colors are random.
- Auth: `resolveIdentity` supports dev identities (`VITE_DEV_MODE`) and Clerk tokens for HTTP, Socket.IO, and Hocuspocus. No plan/entitlement concept yet.

## Locked decisions (this spec)

| Topic | Decision |
|---|---|
| Execution | Piston self-hosted for local dev (default). Judge0 self-host driver retained for future VPS deploy. Mock fallback. All behind `CodeExecutor`; swap = env var. |
| Auth/plans | Identity gains `plan: 'free' \| 'pro'`. Dev mode: UI plan switcher, server trusts declared plan only in dev. Clerk mode: plan read from Supabase profile (default `free`). |
| Entitlements | Single source: `entitlementsFor(plan)` on server, `useEntitlements()` on client. No inline `plan === 'pro'` checks. |
| Supabase | Server-side only via service-role key. Clerk user ID is the primary key — no separate Supabase identity. Fallback to `Store`-backed profile repo when Supabase env is absent. |
| Editor | CodeMirror 6, VS Code-style chrome. Tiered intelligence (see §5). Language tooling lazy-loads per room language. |
| AI review | `@file` mention in chat, one file per message, server resolves content from room state (files outside the workspace tree are structurally unreachable). OpenRouter free models, fallback list, per-user daily quotas. |
| Rooms | Language chosen at creation, locked for room lifetime. Console runs only files matching the room language (client-disabled + server-rejected). |
| Presence | Host's saved palette assigns colors: host color + ordered participant slot colors by join order. Settings for notifications and join approval drive live workspace behavior. |
| Dashboard | Dev mode + no session: mock user with generic numbers (`devMocks.ts`). Real Clerk session: live data from `/api/*`. |
| Billing | Display-only: real usage counters, plan display, mock invoice history. No payment processor. |
| Testing | Vitest server units + contracts; smoke scripts extended; manual E2E checklist. Playwright = stretch, not MVP. |

## §1 Identity, plans & entitlements

`Identity` becomes `{ userId, name, plan }`.

- **Dev mode** (`VITE_DEV_MODE=true` client / `DEV_MODE=true` server): the app shell renders a plan switcher (free/pro). The client sends the chosen plan with dev auth payloads; `resolveDevIdentity` accepts it only when dev mode is on. Everything — AI review, completions, quotas — is exercisable locally without Clerk or Supabase.
- **Clerk mode:** `verifyClerkToken` resolves the user, then the profile repo supplies `plan` (default `free` on first sight, profile upserted).

Entitlement map (single definition, `server/lib/entitlements.ts`, mirrored client-side):

| Entitlement | free | pro |
|---|---|---|
| `execDailyLimit` | 50 | 500 |
| `aiDailyLimit` | 20 | 200 |
| `aiReview` (@-mention) | yes (counts against quota) | yes |
| `aiCompletions` (ghost text) | no | yes |
| `maxActiveRooms` | 2 | 10 |

Client: `useEntitlements()` hook reads the identity's plan and exposes booleans/limits; all feature gating goes through it. Server: quota middleware reads `entitlementsFor(identity.plan)` instead of hardcoded limits.

## §2 Supabase persistence (server-side only)

The browser never talks to Supabase. `server/services/profileRepo.ts` exposes a `ProfileRepo` interface with two drivers:

- `SupabaseProfileRepo` — `@supabase/supabase-js` with `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` (server env, never `VITE_*`).
- `StoreProfileRepo` — same interface on the existing `Store` (Redis/in-memory) for dev/offline.

Factory picks Supabase when env vars exist, otherwise Store, logged at startup (same pattern as `createExecutor`/`createStore`).

Tables (SQL migration checked into `docker/supabase/schema.sql` for reproducibility):

```sql
profiles   (clerk_user_id text PK, display_name text, avatar text,
            plan text default 'free', created_at timestamptz default now())
settings   (user_id text PK references profiles,
            appearance jsonb,     -- { appTheme, editorTheme, myCursorColor, participantColors: string[] }
            notifications jsonb,  -- { notifyOnJoin: bool }
            privacy jsonb,        -- { requireJoinApproval: bool }
            updated_at timestamptz default now())
usage_daily (user_id text references profiles, date date,
            runs int default 0, ai_calls int default 0, active_minutes int default 0,
            PRIMARY KEY (user_id, date))
```

Routes (Express, Clerk/dev-authenticated): `GET/PUT /api/profile`, `GET/PUT /api/settings`, `GET /api/usage?days=30`. The server increments `usage_daily` on each successful run and AI call; `active_minutes` accrues from Socket.IO session duration on disconnect (rounded to whole minutes). All usage writes are fire-and-forget: failures are logged, never block the user action.

`src/lib/supabase.ts` and `src/lib/upstash.ts` are deleted; the client uses only `/api/*`.

## §3 Room lifecycle & the language-locked workspace

Room creation: `{ name, language }` where language ∈ keys of the executor runtime map (`javascript, typescript, python, java, cpp, go`). Existing behavior kept: config in Redis, Yjs doc seeded with `main.<ext>` from `LANGUAGE_TEMPLATES`.

New at creation time, the server snapshots the **host's settings** into room config: `{ palette: { hostColor, participantColors[] }, notifyOnJoin, requireJoinApproval }`. Room behavior is therefore stable for the room's lifetime even if the host edits settings mid-session.

**Language lock rule (both layers):**
- Client: Run button enabled only when the active file's extension matches the room language; otherwise disabled with tooltip "This is a Python room — only .py files can run."
- Server: `execute-code` validates the requested language against room config and rejects mismatches with a typed error. The client sends `{ roomId, fileId }`; the server derives language and code from room state (removes trust in client-sent code language pairing).

**Join flow:**

```
joiner -> socket join-room
  if room.requireJoinApproval:
      joiner enters 'waiting' state (UI: "Waiting for host to let you in…")
      host socket receives join-request { name } -> modal "Let <Name> into this room?"
      approve -> admitted; deny -> rejected with message
      no host connected OR 60s timeout -> deny
  else: admitted immediately
  if room.notifyOnJoin: host receives toast "<Name> joined"
```

Approval state lives in Redis (`room:<id>:pending`), so a server restart doesn't strand joiners in limbo (pending entries expire with a TTL).

## §4 Presence: named cursors & the host palette

Slot assignment: host gets `palette.hostColor`. Each non-host participant is assigned the **lowest free index** in `palette.participantColors` at admit time, stored in Redis with the room membership, stable across rejoins for the room's lifetime. If participants exceed palette length, colors cycle (index mod length).

Color + name travel in Yjs awareness `{ name, color }`. y-codemirror.next renders remote selections; custom CSS renders a Replit-style **name flag** above each remote caret — fully visible on movement, collapsing to a thin colored flag after ~2s idle. The participants panel and tldraw presence consume the same awareness colors. No random color assignment remains anywhere.

## §5 File explorer & editor

**Explorer (fix to reliable CRUD):** create file, create folder, rename (F2 / context menu, inline edit), delete (Delete key / context menu, confirm), nested folders. Validation: no duplicate siblings, no `/` or empty names. All ops go through the existing socket tree ops with zod validation, update the shared tree, and are persisted. Drag-to-move: **out of scope for MVP.**

**Editor chrome (roadmap Phase 4, scoped to MVP):** tab bar with dirty dots, close buttons; VS Code Dark+ palette (`#1e1e1e / #252526 / #333333 / #007acc`); minimap (`@replit/codemirror-minimap`); status bar (language, line:col, connection state).

**Tiered intelligence:**

| Tier | Languages | Capabilities |
|---|---|---|
| 1 | JS, TS | TypeScript language service in a **web worker** (`@typescript/vfs` + `typescript`): completions, diagnostics, hover types, signature help. Multi-file: worker fed all workspace `.ts/.js` buffers. |
| 2 | Python | Indentation-aware editing, `@codemirror/lang-python` completions, buffer/keyword completions, lightweight syntax diagnostics (client-side tokenizer checks — unbalanced brackets/indent errors). No Pyright/WASM (too heavy for MVP). |
| 3 | Java, C++, Go | Highlighting, bracket matching, auto-indent, buffer-word completions (`@codemirror/autocomplete` anyword). |

Tooling lazy-loads per room language via dynamic import — a Python room never downloads the TS worker bundle.

## §6 Console & execution

Pipeline: Run → socket `execute-code { roomId, fileId }` → entitlement quota check → language-lock check → `CodeExecutor.execute` → result to console.

Console states, visually distinct:
- **Running** — spinner + elapsed time.
- **Success** (exit 0) — stdout, green status line `✓ exited 0 in 320ms`.
- **Runtime error** — stdout (if any) then stderr in red, `✗ exited <code>`; "Explain this error" button (AI, entitlement-gated).
- **Compile error** — compiler output in red (Judge0/Piston compile stage distinguished from run stage).
- **Quota exceeded** — clear message with plan limit and reset time.
- **Executor down** — actionable: "Execution engine unreachable — run `npm run piston:up`." (dev) / generic retry message (prod).

Executor selection unchanged: `EXECUTOR=piston|judge0|mock`, Piston default for dev.

## §7 AI @-file review

In the AI chat panel, `@` triggers an autocomplete over the workspace file tree. One `@file` per message (MVP). The message carries `{ text, filePath }`; the **server** resolves file content from room state (Yjs/Redis) — a path not in the tree returns a typed error, so out-of-workspace review is impossible by construction.

New prompt template `reviewMessages(fileName, language, code)` in `server/ai/prompts.ts`: structured review (summary, bugs, improvements, style), code fenced, 8000-char cap like existing templates. Streams over the existing SSE route with model fallback. Counts against `aiDailyLimit`; ghost-text completions remain pro-only per §1.

## §8 Dashboard

- **Dev mode, no session:** `src/features/dashboard/devMocks.ts` (relocated MOCK_USER + generic usage numbers) renders the full dashboard so every widget is visually testable.
- **Real session:** profile, settings, usage charts, billing (plan + mock invoices) from `/api/profile`, `/api/settings`, `/api/usage`.
- Settings tabs write through `PUT /api/settings`; appearance (incl. cursor palette), notifications, and privacy immediately affect subsequently created rooms (§3 snapshot).

## §9 Cleanup (delete list)

- `@monaco-editor/react` dependency + stale Monaco importmap in `index.html` (flagged by graph audit).
- `@upstash/redis` dependency, `UpstashStore`, `src/lib/upstash.ts`.
- `src/features/workspace/components/Whiteboard.tsx` (legacy; tldraw is the canvas).
- `src/lib/supabase.ts` client stub (replaced by server-side repo).
- Dashboard mock constants **except** those relocated into `devMocks.ts` (dev-only).
- Any remaining dead code paths surfaced during implementation (empty catch blocks, unused exports) — removed opportunistically with tests green.

Kept deliberately: `docker/judge0/` + `Judge0Executor` (future VPS), `docker/piston/` + `PistonExecutor` (dev default), `MockExecutor`.

## §10 Testing

- **Vitest (server):** auth/identity (dev + Clerk paths, plan resolution), entitlements map, quota scoping per plan, executor contract (mock + Piston against local container), profile repo contract (Store driver; Supabase driver behind env guard), AI routes (mocked provider): @-review path resolution, quota, SSE framing. Room logic: palette slot assignment (join order, rejoin stability, cycling), join-approval state machine (approve/deny/timeout/no-host), language-lock rejection.
- **Smoke scripts:** `room-smoke.mjs` extended for join-approval and slot colors; `piston-smoke.mjs` as-is; `smoke-socket.mjs` as-is.
- **Manual E2E checklist** (`docs/testing/manual-e2e-checklist.md`): two browsers — create pro-plan room (dev switcher) → second browser requests join → approve → co-edit with named colored cursors → run `main.py` (success) → introduce error → run (red console + explain) → `@main.py` review in chat → settings change → new room reflects it.

## Implementation decomposition (4 plans, dependency order)

1. **Plan A — Identity, entitlements & persistence:** Identity.plan, dev plan switcher, entitlements map/hook, ProfileRepo (Store + Supabase drivers), schema.sql, `/api/profile|settings|usage`, usage counters, dashboard wiring (mock vs live), Upstash/supabase-stub deletion.
2. **Plan B — Room lifecycle & presence:** settings snapshot into room config, join approval flow, join notifications, palette slot assignment, named cursor flags, language-lock (client + server), console state redesign.
3. **Plan C — Editor & explorer:** explorer CRUD hardening, tab bar/chrome/minimap/status bar, tiered intelligence (TS worker; Python tier 2; tier 3 anyword), lazy per-language loading, Monaco/importmap deletion.
4. **Plan D — AI review & final sweep:** finish `/api/ai/*` client wiring (chat SSE, ghost text pro-gated), @-mention autocomplete + server path resolution, review prompt, remaining cleanup, smoke script extensions, manual E2E checklist doc.

Each plan is independently testable and lands at a commit boundary (user commits).

## Stage gates (self-healing loop)

After **every task** within a plan, and again at **every plan boundary**, run the validation loop before proceeding:

1. TypeScript typecheck (`tsc --noEmit`) — zero errors.
2. `npm test` (vitest) — all green, including pre-existing tests.
3. The smoke script(s) relevant to the touched area (room/piston/socket).
4. On any failure: diagnose root cause (systematic-debugging), fix, and re-run the loop — do not carry red state forward or paper over failures.
5. A plan is complete only when all four gates pass and the touched user flow has been exercised end-to-end (dev server + browser where applicable).
