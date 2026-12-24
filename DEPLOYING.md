> Start with [the current showcase deployment guide](docs/SHOWCASE-DEPLOYMENT.md). It covers the compiled Docker backend, optional providers and current commands. The fuller topology below is reference material. Run scoped `preflight` checks before a production release.

# Deploying CodeCollab

This runbook uses a static Vite frontend on Vercel and one long-lived Node web service on Render. The backend keeps Socket.IO and Hocuspocus WebSocket connections open, so it must not be deployed as a serverless function.

## Recommended production topology

```text
Browser
  | HTTPS / WSS
  +--> Vercel: static React application
  |
  +--> Render starter web service: Express + Socket.IO + Hocuspocus
          |--> managed Redis over TLS: rooms, quotas, queue state
          |--> Supabase: profiles, settings, usage history (optional)
          |--> managed Judge0: isolated code execution
          +--> OpenRouter: optional AI requests

Clerk authenticates the browser and the backend verifies Clerk tokens.
```

One instance is the verified local showcase target. Room coordination includes shared Redis primitives -- the Socket.IO Redis
adapter, cluster-wide admission and file-tree locks, shared rate limits, and the
Hocuspocus Redis extension for Yjs documents. Set `MULTI_INSTANCE=true` before raising
the instance count; the server refuses to start with that flag unless `REDIS_URL` is
configured. See "Running more than one instance" below.

## Before you start

You need:

- A GitHub repository containing this code.
- A domain you control for a real Clerk production instance.
- Vercel and Render accounts.
- A TLS-enabled managed Redis database with a `rediss://` connection URL.
- A Clerk production application and its publishable and secret keys.
- A managed Judge0-compatible endpoint, or a separately secured Piston deployment.
- Optional Supabase and OpenRouter accounts.

Do not expose the repository's Piston container directly to the public internet. It has no application-level authentication. For a public launch, a managed Judge0 endpoint is the simplest safe execution option.

## 1. Verify the release locally

Use Node 22 (the compiled backend targets Node 22).

```bash
npm ci
npm run check
```

The final `npm run build` output is `dist/`. Do not deploy if type checking, unit tests, or the production build fails. Complete the browser acceptance checklist below before sharing the URL.

## 2. Create the production data services

### Redis

Create a managed Redis database with persistence and TLS. Copy its `rediss://` URL. The backend intentionally refuses to start in production without Redis unless `ALLOW_IN_MEMORY_STORE=true`; do not set that escape hatch for a public deployment.

### Supabase (recommended)

1. Create a Supabase project in the same geographic region as the Render service.
2. Run [docker/supabase/schema.sql](docker/supabase/schema.sql) in the SQL editor.
3. Copy the project URL.
4. Create a server secret key (`sb_secret_...`). Use the legacy service-role key only for an older project that has not migrated.

The secret key belongs only in Render. Never prefix it with `VITE_` and never put it in Vercel.

## 3. Configure Clerk production authentication

1. In Clerk, create or activate a production instance.
2. Add the production domain you own and complete Clerk's DNS records.
3. Configure the sign-in methods you want to support.
4. Copy the production publishable key and secret key.
5. Add the final frontend origin, such as `https://app.example.com`, to Clerk's allowed redirect/origin configuration.

CodeCollab renders Clerk's real sign-in component when `VITE_CLERK_PUBLISHABLE_KEY` is present. The username-only modal exists only when the Vite development flag is true and no Clerk key is configured.

## 4. Configure the execution provider

For managed Judge0:

```text
EXECUTOR=judge0
JUDGE0_API_URL=https://your-provider.example.com
JUDGE0_API_KEY=<secret>
JUDGE0_AUTH_HEADER=Authorization
```

Use the header name and key format your provider specifies. For RapidAPI-style providers, the header is commonly `X-RapidAPI-Key`. Test all six configured languages before inviting users: JavaScript, TypeScript, Python, Java, C++, and Go.

If you operate Piston on a separate private VM, set `EXECUTOR=piston` and `PISTON_API_URL=https://.../api/v2`. Put it behind authentication or a private network and allow only the backend to reach it.

## 5. Deploy the backend on Render

The repository includes [render.yaml](render.yaml). In Render:

1. Select **New > Blueprint** and connect the repository.
2. Confirm the `codecollab-api` web service uses the Starter plan. This avoids the cold-start behavior of a sleeping free instance.
3. Enter every value marked `sync: false`.
4. Keep the instance count at one.
5. Deploy and watch the logs.

Required Render variables:

| Variable | Value |
| --- | --- |
| `ALLOWED_ORIGINS` | Exact frontend origin, for example `https://app.example.com`; comma-separate intentional preview origins |
| `REDIS_URL` | Managed TLS Redis URL (`rediss://...`) |
| `CLERK_SECRET_KEY` | Clerk production secret key |
| `EXECUTOR` | `judge0` for the recommended topology |
| `JUDGE0_API_URL` | Managed execution endpoint |
| `JUDGE0_API_KEY` | Execution provider secret |
| `JUDGE0_AUTH_HEADER` | Provider-specific header name |
| `SUPABASE_URL` | Supabase project URL, if used |
| `SUPABASE_SECRET_KEY` | Supabase server secret, if used |
| `OPENROUTER_API_KEY` | Optional production AI key |
| `AI_MODELS` | Comma-separated paid or capacity-backed model slugs |
| `AI_COMPLETION_MODEL` | Model slug used for editor completions |

The Blueprint already fixes these safety values: `NODE_ENV=production`, `DEV_MODE=false`, `DEFAULT_PLAN=free`, `QUOTA_FAIL_OPEN=false`, `ALLOW_IN_MEMORY_STORE=false`, and `ALLOW_MOCK_EXECUTOR=false`.

Verify the deployed API:

```bash
curl -i https://YOUR-SERVICE.onrender.com/health
curl -s https://YOUR-SERVICE.onrender.com/ready | jq
```

Expected JSON from `/health`:

```json
{"ok":true,"storage":"redis"}
```

If it says `memory`, do not continue. If startup fails, the log now names the missing production dependency instead of silently using an ephemeral fallback.

### The three probes

| Path | Question it answers | Use it for |
| --- | --- | --- |
| `/live` | Is the process running? Depends on nothing external. | Container liveness. Never wire a dependency into this: an executor outage must not make the platform kill and restart a healthy API. |
| `/health` | Is the state store reachable? | The platform health check (`render.yaml` points here). 503 when Redis is unreachable. |
| `/ready` | Should this instance take traffic? Reports the store, the executor, exec-worker heartbeats, and whether document persistence is failing. | Monitoring, alerting, and manual diagnosis. 503 if any dependency is down. |

`/ready` is the one to alert on. It is the only place that distinguishes "the API is up"
from "the API is up and quietly failing to save anyone's edits".

## 6. Deploy the frontend on Vercel

1. Import the same GitHub repository into Vercel.
2. Use the Vite preset, `npm run build`, and output directory `dist`.
3. Add the variables below to the Production environment.
4. Deploy, attach `app.example.com`, and redeploy after DNS is active.

| Variable | Example |
| --- | --- |
| `VITE_DEV_MODE` | `false` |
| `VITE_SOCKET_URL` | `https://api.example.com` or the Render HTTPS URL |
| `VITE_HOCUSPOCUS_URL` | `wss://api.example.com/collaboration` |
| `VITE_CLERK_PUBLISHABLE_KEY` | Clerk production publishable key |

Vite variables are compiled into the browser bundle. Changing them requires a new Vercel deployment. Never put a Redis password, Clerk secret, Supabase secret, Judge0 key, or OpenRouter key in a `VITE_` variable.

## 7. Close the origin loop

After the frontend domain is final:

1. Set Render `ALLOWED_ORIGINS` to the exact HTTPS frontend origin. Do not use `*` and do not include a trailing slash.
2. Add that origin to Clerk's production configuration.
3. If you use Vercel preview deployments, add only the preview origins you intend to test. Remember that each additional origin can call the public API from a browser.
4. Redeploy the Render service after changing CORS.

## 8. Production acceptance checklist

Run this from a fresh browser profile and, for collaboration, a second device or network:

- [ ] `GET /health` returns `ok: true` and `storage: redis`.
- [ ] The Vercel page loads with no console errors.
- [ ] Clerk sign-in completes and refresh preserves the session.
- [ ] A playground can be created and reopened from Recent rooms.
- [ ] Each of the six languages executes real code, not `[Mock]` output.
- [ ] A collaboration invite opens for a second signed-in user.
- [ ] Code edits, remote selections, presence, and the whiteboard synchronize both ways.
- [ ] Host approval, denial, removal, and end-room controls behave correctly.
- [ ] Profile and appearance settings survive a backend restart.
- [ ] Free users cannot use AI completions and cannot create more than two active rooms.
- [ ] AI failures show a recoverable state and do not expose provider errors or keys.
- [ ] Mobile landing and dashboard screens have no horizontal page overflow.

Check the built frontend for accidental server secrets:

```bash
rg -n "SUPABASE_SECRET|SUPABASE_SERVICE_ROLE|CLERK_SECRET|REDIS_URL|sk_live|sk_test|sk-or-v1" dist
```

The command should print no matches.

## 9. Operations

### Deployments and rollback

- Vercel and Render auto-deploy from the connected branch.
- Keep the CI workflow required on the protected `main` branch.
- If a release fails, use the hosting provider's rollback to the last healthy deployment, then investigate on a separate branch.
- Read "Running more than one instance" before raising the instance count above one.

### Credential rotation

1. Create the replacement credential at the provider.
2. Update it in Render or Vercel as appropriate.
3. Redeploy and run the acceptance checks.
4. Revoke the old credential only after the new deployment is healthy.

### Monitoring

- Alert on Render restarts and failed `/health` checks.
- Track 401, 403, 429, and 5xx response rates.
- Set a spending cap on the OpenRouter and execution-provider keys.
- Watch Redis memory, connection count, and persistence health.
- Review Clerk sign-in errors after domain or DNS changes.

## Running more than one instance

Everything below is in place, so a second instance no longer splits rooms:

| Concern | How it is handled |
| --- | --- |
| Broadcasts (`user:joined`, kicks, `session-ended`) | Socket.IO Redis adapter, attached automatically whenever the live store is Redis. |
| Finding an approved joiner's socket | `fetchSockets()` through the adapter, so a joiner connected to another instance is reachable as a `RemoteSocket`. |
| Room admission and capacity | Redis `SET NX PX` lock per room, released with a compare-and-delete script so an expired lock is never stolen back. |
| File-tree read-modify-write | The same lock, keyed per room. |
| Run and AI rate limits | Redis token buckets, refilled and consumed inside one Lua script. |
| Yjs documents | Hocuspocus Redis extension (`MULTI_INSTANCE=true`), which syncs updates and awareness between instances. |
| Code execution reads | `execute-code` resolves file content through a direct connection, so it sees the newest state even when the document is open on another instance. |

To scale out:

1. Confirm `REDIS_URL` points at a Redis both instances share.
2. Set `MULTI_INSTANCE=true`.
3. Raise the instance count.
4. Check `/ready` on each instance: `multiInstance` must be `true` on all of them.

Two caveats that remain:

- Every instance holds its own copy of an open document in memory, synchronised over
  Redis. That is fine for the room sizes this product allows (four people) but it is
  not a substitute for a document-routing layer at large scale.
- If Redis becomes unreachable, the locks and rate limits degrade to per-process
  behaviour rather than failing every request. That is the right trade for one
  instance and is a correctness risk across several, so alert on `/ready`.

## Known production limitations

- Every instance keeps its own in-memory copy of each open document, synchronised over Redis. Fine at this product's room sizes; not a document-routing layer.
- Billing and self-service plan upgrades are not implemented, so new users default to Free.
- Code execution availability and language versions depend on the configured provider.
- OpenRouter free models have low shared limits and are not a reliable production capacity plan.
- No organization administration, audit log, or enterprise compliance claim is implemented.
