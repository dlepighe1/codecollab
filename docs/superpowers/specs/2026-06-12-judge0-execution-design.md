# Phase 2: Judge0 Execution + Docker — Design

Date: 2026-06-12
Status: Approved (scope locked in `2026-06-11-roadmap.md`)

## Goal

Replace Piston with Judge0 behind a `CodeExecutor` abstraction so the execution backend is a
config swap: Judge0 CE cloud free quota today (RapidAPI or Sulu), self-hosted Judge0 in Docker
(WSL2 locally, VPS at ~100 users) tomorrow — zero code changes between them. Add per-user daily
execution quotas on top of the Phase 1 burst rate limit.

## Non-goals

- Running the Node app itself in Docker (native `npm run dev`/`npm run server` stays the dev
  workflow on Windows; containerizing the app happens at VPS migration time).
- Queues (BullMQ etc.) — the in-process limiter is enough for one free-tier instance; the
  executor interface is the seam where a queue slots in later.
- stdin support, multi-file execution, custom time/memory limits (YAGNI for now).

## Design

### 1. `CodeExecutor` interface (`server/services/executor.ts`)

```ts
interface ExecResult { stdout: string; stderr: string; exitCode: number; }
interface CodeExecutor { execute(req: { language: string; code: string }): Promise<ExecResult>; }
```

Factory `createExecutor()` selects by env:
- `EXECUTOR=judge0` (or unset with `JUDGE0_API_URL` present) → `Judge0Executor`
- `EXECUTOR=mock` (or nothing configured) → `MockExecutor` (canned output, works offline)

The executor is created once in `server/index.ts` and injected into `registerRoomHandlers`.
The Piston service (`server/services/piston.ts`) is deleted.

### 2. `Judge0Executor` (`server/services/judge0.ts`)

- **Provider-agnostic config:** `JUDGE0_API_URL` plus optional `JUDGE0_API_KEY` and
  `JUDGE0_AUTH_HEADER`. This covers all three deployments:
  - RapidAPI: url `https://judge0-ce.p.rapidapi.com`, header `X-RapidAPI-Key`
  - Sulu: url `https://judge0-ce.p.sulu.sh`, header `Authorization`, key `Bearer <token>`
  - Self-hosted: url `http://localhost:2358`, header `X-Auth-Token` (or none)
- **Submission:** `POST {url}/submissions?base64_encoded=true&wait=true` with
  `{ source_code: base64(code), language_id }`. `wait=true` is the synchronous mode — fine at
  our scale, and the Phase 1 token bucket caps concurrency pressure.
- **Language IDs** (Judge0 CE stable IDs), keyed by the names the client already sends
  (including the `c++` alias): javascript 63, typescript 74, python 71, java 62, c++/cpp 54, go 60.
- **Result normalization** (pure function, unit-tested):
  - stdout/stderr base64-decoded
  - `compile_output` (base64) appended to stderr (compilation errors, status 6)
  - `status.id === 3` (Accepted) → exitCode 0; everything else → exitCode 1, with
    `status.description` used as stderr when Judge0 returns none (e.g. status 5 "Time Limit Exceeded")
- 35s fetch timeout via AbortController (matches the client's 35s wait).

### 3. Daily quota (`server/lib/quota.ts`)

- Redis counter `quota:exec:{userId}:{YYYY-MM-DD}` — `incr` on each run, `expire` 26h on first
  increment, limit `EXEC_DAILY_LIMIT` (default 50, matching the Judge0 cloud free tier).
- `Store` interface gains `incr(key)` and `expire(key, seconds)` (both implementations).
- Order of checks in `execute-code`: membership → burst bucket (5/min) → daily quota → executor.
  Exceeding either returns a friendly stderr message, never an exception.

### 4. Client cleanup

- `LANGUAGE_MAP.piston` renamed to `runtime` (`src/constants/languages.ts`,
  `src/features/workspace/WorkspaceLayout.tsx`).
- `cleanPistonOutput` → `cleanRuntimeOutput`, keeping the Piston path regex (harmless) and
  adding nothing Judge0-specific (Judge0 stderr is already clean).
- No protocol change: the client still emits `execute-code {roomId, language, code}` and renders
  `{stdout, stderr, exitCode}`.

### 5. Self-hosted Judge0 (Docker)

- `docker/judge0/docker-compose.yml` + `docker/judge0/judge0.conf`: the standard Judge0 CE
  1.13.1 four-service stack (server, workers, PostgreSQL, Redis), ports `2358:2358`.
- WSL2 caveat documented in the compose file header: Judge0's isolate sandbox needs cgroup v1
  (`kernelCommandLine = systemd.unified_cgroup_hierarchy=0` in `.wslconfig`), and the workers
  run `privileged: true` — which is exactly why Judge0 gets its own compose stack instead of a
  PaaS free tier.
- Generated secrets are placeholders the user fills in; the conf file is gitignored with a
  committed `.example` variant.

### 6. Environment

```
EXECUTOR=judge0|mock          # default: judge0 if JUDGE0_API_URL set, else mock
JUDGE0_API_URL=               # e.g. https://judge0-ce.p.sulu.sh or http://localhost:2358
JUDGE0_API_KEY=               # optional
JUDGE0_AUTH_HEADER=           # default X-Auth-Token; X-RapidAPI-Key for RapidAPI; Authorization for Sulu
EXEC_DAILY_LIMIT=50
```

`PISTON_API_URL` is removed everywhere.

## Error handling

- Judge0 HTTP errors / timeouts → `{stdout:'', stderr:'Execution service unavailable — try again shortly.', exitCode:1}`, logged with status code.
- Unknown language → stderr "Unsupported language: <lang>" without calling the API.
- Quota/rate-limit rejections are ack'd results, not errors; the room keeps working.

## Testing

- TDD on `normalizeJudge0Response` and `languageIdFor` (pure functions).
- `Judge0Executor.execute` with `fetch` stubbed (vitest `vi.stubGlobal`): happy path, compile
  error, TLE, HTTP 429, timeout.
- Quota: InMemoryStore-backed tests — under limit allows, at limit rejects, key includes the date.
- Factory selection by env.
- Manual: run against self-hosted Judge0 in WSL2 (or cloud key if available); `EXECUTOR=mock` run works offline.

## Acceptance criteria

1. With nothing configured, the run button works via `MockExecutor` (offline-friendly).
2. With `JUDGE0_API_URL` set, runs go through Judge0 and render stdout/stderr/compile errors correctly.
3. The 51st run of a day (default limit) is rejected with a quota message; burst spam still trips the 5/min bucket first.
4. `grep -ri piston server/ src/` returns nothing.
5. `docker compose -f docker/judge0/docker-compose.yml up -d` on WSL2 yields a working Judge0 at `localhost:2358` (manual).
6. All tests pass, typecheck clean, frontend build green.
