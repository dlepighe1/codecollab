# Deploying the project showcase

This is a deliberately limited, authenticated showcase: shared rooms, file editing,
presence, and server-saved challenge drafts work. Run, grading and AI are optional;
disabled services are identified in the interface and rejected by the backend.
It is not a fake sign-in or a mock-production mode. Use sample code only.

## Required services and ownership

| Item | Supplied by this repository | You must supply |
| --- | --- | --- |
| Frontend | Vercel configuration, build-time validation, optional whiteboard removal | Frontend project/domain and public Clerk key |
| Backend | Non-root multi-stage Docker image, compiled Node 22 entrypoints, readiness and shutdown handling | One long-lived Render web service |
| Identity | Clerk session verification and protected routes | Production Clerk app, secret key, allowed frontend domain |
| Persistent data | Redis-backed rooms, profiles, settings, usage and challenge drafts | Private persistent Redis, no-eviction policy, backup schedule |
| Optional execution | Piston/Judge0 integration, resource limits, grading | Isolated provider with supported languages installed |
| Optional whiteboard | Build flag and license configuration | Domain-valid SDK license when enabled |
| Optional AI | Explicit unavailable state; no mock calls counted as real usage | Provider key, spending limits, disclosure and live acceptance |

## Configure and deploy

1. Keep the current changes together in a reviewed Git commit. Do not deploy a dirty
   checkout or commit filled environment files. Run `npm ci`, `npm run check`,
   `npm run audit:prod`, `npm run test:release`, and `npm run test:e2e`.
2. Use `.env.showcase.example` as the configuration list. Set backend variables in
   Render and only `VITE_*` variables in Vercel. No private key belongs in a frontend
   variable or Docker build argument. The image excludes local environment files.
3. Provision private persistent Redis with backups and **noeviction**. Set
   `PROFILE_STORAGE=redis` to avoid requiring Supabase. Existing deployments using
   Supabase should keep that driver; do not switch stores without migrating data.
4. Deploy the backend using `render.yaml` or the Dockerfile. Its default is
   `DEPLOYMENT_MODE=showcase`, `EXECUTOR=disabled`, `MULTI_INSTANCE=false` and
   `EXEC_WORKER=false`. Set exact HTTPS `ALLOWED_ORIGINS`, `CLERK_SECRET_KEY`,
   and `REDIS_URL`. The `/ready` health check must pass before sharing the URL.
5. Set frontend `VITE_DEV_MODE=false`, `VITE_CLERK_PUBLISHABLE_KEY`, HTTPS
   `VITE_SOCKET_URL`, WSS `VITE_HOCUSPOCUS_URL` ending in `/collaboration`, and
   `VITE_ENABLE_WHITEBOARD=false`. Vercel runs `npm run build:deploy`, which checks
   frontend configuration before building. This removes tldraw from the build.
6. Configure the Clerk production domain and sign-in flow. Run the acceptance steps
   below using real Clerk accounts. Development identities in automated tests do
   not prove production sign-in works.

Validate environments separately: `node scripts/preflight.mjs --scope=server` in the
backend environment, and `node scripts/preflight.mjs --scope=client` in the frontend
environment. `--scope=all` checks a combined local configuration. Blank example
keys are intentionally rejected. These checks do not purchase or provision services.

Render supports persistent WebSockets and sends SIGTERM before replacing an
instance. This app rejects new work while draining, closes collaboration sockets,
flushes documents, and imposes a 25-second shutdown deadline within Render's
configured 30-second window. Failed persistence produces a nonzero exit; abrupt
crashes can still lose edits inside the snapshot window.
[Render WebSockets](https://render.com/docs/websocket),
[Render health checks](https://render.com/docs/health-checks).

The image separates build tools from the runtime and runs as the `node` user.
It does not contain the frontend or local secrets.
[Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/).

## Verify the deployed artifact

```sh
node scripts/verify-deployment.mjs --frontend=https://your-frontend.example.com --backend=https://your-api.example.com --expect-execution=disabled
```

Add `--expect-release=<git-sha>` to verify the backend revision. Render supplies
`RENDER_GIT_COMMIT`; other hosts should set `RELEASE_SHA`. The command checks HTML,
JS/CSS content types, readiness, real authentication configuration, persistent
storage, capability reporting, and rejection of anonymous profile/challenge access.
It sends no source code or credentials. `--allow-local` is explicitly diagnostic.

Before sharing with reviewers, use two fresh browser profiles:

- Sign in independently, open a room link directly, and verify it stays on that room.
- Type in both clients, create/switch files, reload, disconnect/reconnect, and reopen.
- Verify join approval, denial, participant removal and ending a room.
- Save a challenge draft and reload. Disabled execution must never award a score.
- Confirm disabled Run/whiteboard controls and AI explanations at desktop and 390px.
- Restart the backend after stored edits and confirm the room and draft return.
- Verify changes to settings survive sign-out/sign-in.
- Check that no private credentials appear in browser assets, requests or logs.

For an automated persisted-restart check, point `RELEASE_TEST_REDIS_URL` at a
dedicated test Redis database and run `npm run test:release`. It uses random room
and user IDs, waits for an actual snapshot, restarts the compiled backend, checks
the restored text and deletes only its own test keys. It never flushes Redis.
The separate legacy contract suite uses FLUSHDB: `REDIS_TEST_URL` must ALWAYS be
a disposable test database. CI configures isolated databases for each suite.

## Enable the full features later

- Execution: configure an isolated Piston or Judge0 provider, set `EXECUTOR`, change
  `DEPLOYMENT_MODE=full`, and require `/ready` to verify all mapped language versions.
  Test correct, incorrect, timed-out and unavailable challenge submissions. Never
  put privileged execution on the web host or expose the executor publicly.
- Whiteboard: provide `VITE_TLDRAW_LICENSE_KEY`, set `VITE_ENABLE_WHITEBOARD=true`,
  and rebuild the frontend. Test collaboration with the license's production domain.
- AI: supply `OPENROUTER_API_KEY`, configure provider spending limits and verify
  entitlements and failures. The app tells users that prompts/current code go to
  the provider. Do not advertise AI until these checks pass.

## Backups, rollback and support

- Redis holds durable application data here, not merely a cache. Enable provider
  snapshots/AOF as appropriate, private networking, alerts and noeviction.
- Before the first public demo, back up a populated test room, profile, settings and
  challenge draft. Restore the backup into a **separate** Redis instance. Start a
  staging backend against it and verify those records through the UI. Never restore
  over the only live database. Record backup time, restore duration and observed loss.
- Monitor `/ready` and `/live` externally. Alert on sustained 503s, save failures,
  Redis memory, process restarts and provider spending. Keep alert destinations
  private; the repository does not subscribe an external monitoring account for you.
- Roll back backend and frontend to their previous reviewed revisions. Keep the
  previous image/revision and never overwrite a backup as part of rollback. Redis
  schema changes require a compatible rollback or a separate migration procedure.
- Publish your support contact, data handling/retention notice and deletion-request
  process before inviting people outside a controlled showcase. Room TTL is not an
  account deletion policy: profiles and challenge results remain until removed.
  Self-service account export/deletion is not implemented in this release.

## Scope boundary

One backend instance is the supported showcase target. Shared adapters are present,
but fenced lock leases, worker-recovery improvements, large-room quotas and
multi-instance failure/load acceptance remain before scaling claims. No test here
establishes a user-capacity number or zero-loss crash durability.
