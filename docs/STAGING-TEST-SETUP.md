# Inexpensive staging and testing setup

Recommendation checked October 9, 2026: use Render for the initial staging
deployment. Its managed TLS and WebSocket support fit the existing Dockerfile
and `render.yaml`. Start with one backend instance; do not add instances without
enabling and verifying the distributed collaboration configuration.

## Suggested budget

| Component | Initial choice | Baseline cost |
| --- | --- | --- |
| Frontend | Render Static Site | Free within included usage |
| Backend | Small always-on Render web service, 0.5 CPU / 512 MB | $7/month |
| Redis | Render Key Value, 256 MB persistent plan | $10/month |
| Authentication | Clerk free plan, dedicated test users | Free within included limits |
| Initial generator | Your computer, separate from hosted backend | No additional hosting cost |
| Whiteboard | Valid tldraw trial or eligible hobby key | Check eligibility and expiration |

Allow **$25 for the first staging month**, as a proposed budget, not an approved
purchase or guaranteed bill: $17 compute/storage plus an $8 contingency for
usage and short external generator sessions. Taxes, AI/execution usage and a
commercial tldraw license are excluded. If the 512 MB backend is inadequate,
record that result before resizing; resizing needs a revised budget. Set billing
alerts, inspect quotas before each run and remove temporary generators promptly.
Provider spend controls may cover only selected usage categories.

Free Render backend/Key Value are suitable for initial wiring checks. They are
poor choices for a stable capacity/durability baseline: the backend sleeps after
idle periods and may restart, and free Key Value loses data on restart. Paid Key
Value's connection count concerns backend Redis connections, not browser users.

An alternative is a small Hetzner VM running the backend and private Redis. It
can reduce infrastructure cost and provides Linux traffic shaping, but requires
OS patching, TLS setup, firewalling, persistent volumes and backups. For this
project's first staging test, managed Render is the easier setup. A temporary
Hetzner machine is an option for distributed load generation; confirm region,
hourly price, IPv4 charges, taxes and availability before ordering.

## Account and deployment steps

1. Create a Render account and connect the GitHub repository. Do not grant access
   to unrelated repositories. Create a dedicated staging project.
2. Create a paid Key Value instance in the chosen backend region. Keep external
   access disabled initially; copy its internal Redis connection URL into the
   backend's secret `REDIS_URL` setting. Use a non-evicting policy for document
   storage; review memory usage and backup/recovery facilities before durability
   testing.
3. Create a Docker Web Service using this repository's Dockerfile. Use one
   instance and `/ready` as its health endpoint. The existing `render.yaml` is a
   reference; confirm the current plan name offered by Render.
4. Create a Clerk application/development instance and dedicated test accounts.
   Put its secret key only in backend environment settings. The publishable key
   goes into the frontend build. Never expose development bypass authentication
   on public staging. Test token expiry/refresh as well as initial login.
5. Create a Render Static Site, build with `npm ci && npm run build`, publish
   directory `dist`. Configure the frontend variables below before building.
6. Add the static site's exact HTTPS origin to backend `ALLOWED_ORIGINS`, deploy
   both services, then verify `/live`, `/health`, `/ready`, a real signed-in room,
   editor synchronization and a whiteboard session.

Once deployed, run the prepared TLS/asset/readiness check:

```powershell
$env:STAGING_API_URL='https://YOUR-BACKEND.onrender.com'
$env:STAGING_FRONTEND_URL='https://YOUR-FRONTEND.onrender.com'
node scripts/load/staging-preflight.mjs
```

It verifies certificates using TLS 1.2 or newer, measures a single handshake,
checks the backend probes/authentication mode, and fetches root HTML plus bundled
CSS and JavaScript. It does not prove an authenticated WSS session or performance
under load; those require the staging collaboration clients described below.

Backend environment (secrets entered through Render settings):

```dotenv
NODE_ENV=production
DEV_MODE=false
DEPLOYMENT_MODE=showcase
PROFILE_STORAGE=redis
EXECUTOR=disabled
EXEC_WORKER=false
MULTI_INSTANCE=false
ALLOW_IN_MEMORY_STORE=false
ALLOW_MOCK_EXECUTOR=false
QUOTA_FAIL_OPEN=false
DEFAULT_PLAN=free
ALLOWED_ORIGINS=https://YOUR-FRONTEND.onrender.com
REDIS_URL=SET_IN_SECRET_SETTINGS
CLERK_SECRET_KEY=SET_IN_SECRET_SETTINGS
```

Frontend build settings:

```dotenv
VITE_DEV_MODE=false
VITE_CLERK_PUBLISHABLE_KEY=YOUR_STAGING_PUBLISHABLE_KEY
VITE_SOCKET_URL=https://YOUR-BACKEND.onrender.com
VITE_HOCUSPOCUS_URL=wss://YOUR-BACKEND.onrender.com/collaboration
VITE_ENABLE_WHITEBOARD=true
VITE_TLDRAW_LICENSE_KEY=YOUR_VALID_STAGING_LICENSE
```

Request a tldraw trial key for the staging hostname, or a hobby key if eligible.
Do not assume hobby licensing covers commercial use. Until a valid key is
available, set `VITE_ENABLE_WHITEBOARD=false`; the staging whiteboard test then
remains pending. The project's deployment preflight requires the key when the
whiteboard is enabled.

## Turning staging into measurable results

- Verify four real Clerk users share a room before scaling. Create bounded
  staging identities/session tokens for the generator and handle token renewal.
  The current local harness only supports loopback development identities;
  production authentication support must be added once staging is available.
- Start with 25, 50, then 100 users. Separate arrival/admission limits from
  connected-user performance. Add generators/source IPs rather than disabling
  protection or forging forwarded-IP headers.
- Record revision, region, resource size, workload, document size and client
  location. Collect CPU, working set, event-loop delay, Redis latency/memory,
  collaboration persistence failures, active sockets and client propagation.
- Add generator machines in another region for geographic delay. For controlled
  network degradation use `tc netem` on a dedicated Linux test path. Keep SSH
  management traffic outside the shaping rules. Do not weaken TLS verification.
- Run an hour-long soak after short tests pass; then deliberately restart the
  staging backend and interrupt staging Redis, checking convergence and saved
  state after recovery. Keep these isolated from normal latency baselines.
- Enable real execution next: configure the intended separate executor endpoint,
  switch `DEPLOYMENT_MODE=full` and `EXECUTOR`, and run bounded language/queue and
  timeout tests. Never place untrusted execution alongside the web backend.
- Enable AI and Supabase only when testing those capabilities, with separate
  credentials and usage caps. Disabled/mock paths cannot provide live-provider
  performance evidence.

No account, paid service or cloud resource was created by the local test work.
Next inputs needed: staging URLs, configured accounts/secrets and an explicit
approved spending limit. The $25 figure above is a recommendation.

Sources: [Render pricing](https://render.com/pricing),
[Render free limitations](https://render.com/docs/free),
[WebSockets](https://render.com/docs/websocket),
[Key Value](https://render.com/docs/key-value),
[Clerk pricing](https://clerk.com/pricing),
[tldraw license keys](https://tldraw.dev/sdk-features/license-key),
[Hetzner current price adjustments](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/).
