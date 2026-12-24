# CodeCollab

For a deployable project showcase, start with [SHOWCASE-DEPLOYMENT.md](docs/SHOWCASE-DEPLOYMENT.md).
It uses real Clerk authentication and persistent Redis, with execution, AI and
whiteboard independently optional. `npm run build:server` produces the backend;
`npm start` runs that compiled release. Local development still uses `npm run dev:all`.

An online collaborative IDE. Real-time shared editing (CodeMirror 6 + Yjs/Hocuspocus),
presence and rooms over Socket.IO, a whiteboard (tldraw), and sandboxed code execution
in 6 languages.

Two room types:

| Mode           | Route                       | What it is                                              |
| -------------- | --------------------------- | ------------------------------------------------------- |
| **Playground** | `#/room/playground/<id>`    | Solo sandbox — edit and run, no participants panel       |
| **Collab**     | `#/room/collab/<id>`        | Multiplayer — live cursors, presence, invite, host controls (max 4 people) |

Both share one workspace component and one execution path; Collab additionally renders
the participants panel, invite modal, and host approve/kick controls.

---

## Prerequisites

- **Node.js 22**
- **Docker Desktop** — for Redis and the code executor. Must actually be *running*;
  if the daemon is stopped, rooms fall back to in-memory and code execution fails.

## Quick start

```bash
npm install
cp .env.example .env          # then edit — see "Configuration" below
npm run stack:up              # starts Redis (6379) + Piston (2000) containers
npm run piston:install        # one-time: installs the 6 language runtimes into Piston
npm run dev:all               # server on :3001, client on :3000
```

Open <http://localhost:3000>.

`npm run dev:all` frees ports 3000/3001 of stale processes first and kills both process
trees on Ctrl+C — on Windows a plain `npm run dev` often leaves an orphaned listener
squatting the port. If a port is ever stuck, run `npm run stop`.

The containers use `restart: always`, so after the first `stack:up` they come back
automatically whenever Docker Desktop starts. `piston:install` only needs re-running if you
delete the `piston-packages` volume.

---

## Testing it

### Playground (solo)

1. Choose a display name in the clearly labeled local development access dialog.
2. Dashboard → **Playground** → name it, pick a language → **Start Coding**.
3. The editor opens seeded with a template. Edit it and click **Run Code**.
4. Output appears in the console pane within a second or two.

Only files matching the room's language run (a `javascript` room runs `.js` only). The
Run button is disabled otherwise, and the server enforces the same rule.

### Collab (multiplayer)

1. Dashboard → **Collab Room** → **Create** → **Start Coding**.
2. Click the **+** in the header to copy the invite, or share the URL directly.
3. Open it as a **second, separate user** — a different browser profile or an incognito
   window. A second tab in the same window will *not* work: the dev identity lives in
   `localStorage`, so both tabs are the same person and you'll see one participant.
4. You should see both avatars in the header, live remote cursors with name flags, and
   edits propagating both ways. Either participant can Run Code.

Host controls (kick, end session, join approval) appear only for the room creator.
Someone who was kicked can return only if the host approves their request.
A room holds 4 people. When it is full, a newcomer can take the seat of a guest who has
been gone for more than a minute; the host's seat is always kept.

### Verifying the stack by hand

```bash
curl http://localhost:3001/health                        # {"ok":true,"storage":"redis"}
curl http://localhost:2000/api/v2/runtimes               # 6 languages installed
docker exec codecollab-redis redis-cli KEYS "room:*"     # rooms appear as you create them
npm run check                                            # strict types, tests, production build
```

---

## Configuration

Everything lives in `.env`. The values that matter:

| Variable | Purpose |
| -------- | ------- |
| `DEV_MODE` / `VITE_DEV_MODE` | `true` = no Clerk required. **Keep both in sync.** Never `true` in production. |
| `REDIS_URL` | Room/presence/quota state. Development can use memory; production refuses to start without Redis. |
| `EXECUTOR` | `piston` (default) · `judge0` · `mock` |
| `PISTON_API_URL` | `http://localhost:2000/api/v2` for the local container |
| `SUPABASE_URL` + `SUPABASE_SECRET_KEY` | Optional profile/settings/usage persistence |
| `OPENROUTER_API_KEY` | Optional AI features; empty uses a mock only in development and disables AI in production |
| `EXEC_WORKER` | Optional. `true` = queue runs to a separate worker process |

Two naming traps worth knowing:

- The server reads **`SUPABASE_URL`**, not `VITE_SUPABASE_URL`. Setting only the `VITE_`
  one looks configured but silently leaves profiles on the ephemeral store. The server
  now logs a warning when it sees exactly that.
- `EXEC_WORKER=true` requires you to actually run `npm run worker` in a second terminal.
  Without it every Run Code hangs ~45s and fails. Leave it unset unless you specifically
  want execution scaled out — the default in-process path needs nothing extra.

### No Docker at all?

```bash
EXECUTOR=mock REDIS_URL= npm run dev:all
```

The whole UI, collaboration, and rooms work; Run Code returns canned output. Useful for
frontend work, not for verifying execution.

---

## Choosing an executor: Piston vs Judge0

Execution sits behind a `CodeExecutor` interface (`server/services/executor.ts`), selected
at boot by `EXECUTOR`. Swapping engines is an env change, not a code change — so you can
run one thing locally and another in production.

**Local development → Piston (the default).** One privileged container, no database, no
kernel configuration. Verify `/ready` and execute each language on your own host;
an installed Docker Desktop application alone does not mean its engine is running.

**Self-hosting Judge0 → not recommended.** It needs four containers (API, workers,
Postgres, Redis) *and* a cgroup-v1 kernel for its `isolate` sandbox. On Windows that means
editing `%UserProfile%\.wslconfig` with
`kernelCommandLine = systemd.unified_cgroup_hierarchy=0 swapaccount=1` and running
`wsl --shutdown`. That's a lot of moving parts for an MVP, and cgroup v1 is deprecated.
The compose file is kept in `docker/judge0/` if you want it anyway.

**Production → don't self-host either one on the app server.** Either point `EXECUTOR=judge0`
at managed Judge0 (Sulu or RapidAPI — zero Docker in your deployment), or run the Piston
container on its own small VM and point `PISTON_API_URL` at it. Never run untrusted code
in the same container as your web process.

---

## Deploying

`npm run build` emits a static `dist/`. Follow [DEPLOYING.md](DEPLOYING.md) for the production topology, exact environment variables, provider order, security checks, acceptance tests, rollback, and credential rotation.

The pieces deploy separately:

- **Frontend** — any static host (Vercel, Netlify, Cloudflare Pages). Set the `VITE_*`
  variables at build time.
- **Backend** — needs a long-lived process with WebSocket support, because Socket.IO and
  Hocuspocus both hold persistent connections and Hocuspocus keeps live Y.Docs in memory.
  Render, Railway, Fly.io, or a VPS. **Serverless/edge functions will not work.**
- **Redis** — managed (Upstash over TCP, Redis Cloud) or on the same VPS. Required if you
  want rooms to survive a restart, and required to run more than one server instance.
- **Executor** — managed Judge0, or a Piston container on a separate VM.

For production also: set `DEV_MODE=false` and `VITE_DEV_MODE=false`, configure real Clerk
keys, and set `ALLOWED_ORIGINS` to your actual frontend origin (the permissive
any-localhost CORS rule only applies in dev mode).

If you scale past one backend instance you'll need a Socket.IO Redis adapter and an
adapter-aware socket lookup — a few spots still assume single-node (`io.sockets.sockets.get`).

---

## Troubleshooting

| Symptom | Cause |
| ------- | ----- |
| Blank page, console shows `Socket connection failed: unauthorized` | Stale dev identity in `localStorage` from an older build. It's now cleared automatically on load; otherwise clear site data and log in again. |
| `This room isn't fully initialized yet` | The room config was created without a host. Delete the room's Redis keys (`room:<id>:*`) and rejoin. |
| Run Code hangs then fails | `EXEC_WORKER=true` without `npm run worker` running, or Docker/Piston is down. |
| Editor shows your code but Run executes something else | The editor is bound to a Y.Doc the provider isn't syncing — hard-reload the room. |
| `EADDRINUSE` on start | `npm run stop`, then start again. |
| Piston can't download packages behind a TLS-intercepting AV | Set `PISTON_NODE_TLS_REJECT_UNAUTHORIZED=0` in `docker/piston/.env`. Dev only. |

## Scripts

| Command | Does |
| ------- | ---- |
| `npm run dev:all` | Server + client together, with port cleanup |
| `npm run stop` | Free ports 3000/3001 |
| `npm run stack:up` / `stack:down` | Redis + Piston containers |
| `npm run piston:install` | Install language runtimes into Piston |
| `npm run worker` | Compiled execution worker (run `npm run build:server` first; only with `EXEC_WORKER=true`) |
| `npm run worker:dev` | Local TypeScript worker with `.env` loading |
| `npm run preflight` | Production configuration checks; accepts `-- --scope=client` or `server` |
| `npm run test:release` | Compiled backend and collaboration smoke test |
| `npm run verify:deployment` | Read-only deployed artifact and readiness checks; requires frontend/backend URLs |
| `npm run typecheck` | Strict TypeScript check |
| `npm test` | Vitest suite |
| `npm run check` | Types, unit tests, and production build |
| `npm run audit:prod` | Audit production dependencies and fail on high-severity advisories |
| `npm run build` | Production build to `dist/` |
