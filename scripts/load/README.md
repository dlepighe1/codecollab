# Shared collaboration load tests

`collaboration.mjs` uses the installed Socket.IO, Hocuspocus, Yjs and WebSocket
libraries against a local backend and disposable Redis. It creates groups of
up to four users, seeds a 10 KiB document per room and sends concurrent text,
whiteboard-map and awareness updates. It verifies peer convergence, offline
merge, an actual Redis snapshot, and hydration into a fresh client document.

## Start an isolated backend

In a fresh PowerShell terminal (without provider secrets in its environment):

```powershell
docker run -d --rm --name codecollab-load-redis -p 127.0.0.1:16379:6379 redis:7-alpine
node scripts/build-server.mjs
$env:PORT='3101'
$env:DEV_MODE='true'
$env:NODE_ENV='development'
$env:REDIS_URL='redis://127.0.0.1:16379'
$env:EXECUTOR='disabled'
$env:PROFILE_STORAGE='redis'
$env:LOG_LEVEL='warn'
node --import ./scripts/load/backend-metrics.mjs dist-server/index.mjs
```

The script requires Redis rather than accepting an in-memory fallback. Never
point it at an existing data store. Development identities are restricted to
loopback addresses; this script is deliberately not a public staging client.

## User ladder

Run each step sequentially so results have a defined load level:

```powershell
foreach ($count in 25,50,100,250) {
  $env:LOAD_USERS="$count"
  npm run test:load:collaboration
  if ($LASTEXITCODE -ne 0) { break }
}
```

Defaults: 15 rounds, 500 ms rest between rounds and 1.1 seconds between new
users. The arrival spacing respects the unchanged 1 handshake/second per-IP
limiter. Full concurrent editing starts after all users synchronize. Each text
change is checked at every remote peer; create/move/delete of each whiteboard
record is likewise checked. Partial final rooms are included; a singleton last
room participates in seed, snapshot and reload checks but has no remote peers.

Latency is observed with a 10 ms polling interval on the generator's monotonic
clock; it includes generator scheduling and server work. It is not a precise
network-only latency measurement. Whiteboard transport checks use plain records
in the app's `tldraw` Y.Map; browser rendering is tested separately.
The optional backend import samples process memory, CPU and event-loop delay
every five seconds to `test-results/load/backend-metrics.jsonl`. It was added
after the initial ladder runs and therefore has no historical measurements for
those runs. Its sampling interval is unreferenced, so it does not prevent exit.

## Delayed connections and larger documents

```powershell
$env:LOAD_USERS='4'
$env:LOAD_DELAY_MS='75'
$env:LOAD_SEED_BYTES='100000'
npm run test:load:collaboration
```

The local TCP proxy delays every stream chunk by the requested amount in each
direction, preserving order and stream backpressure. It is an approximation:
it adds queueing delay per chunk, not calibrated packet latency, and introduces
neither packet loss nor TLS. Use Linux `tc netem` on external test infrastructure
for controlled packet-level latency, jitter and loss.

`LOAD_ROUNDS` supports up to 3600 rounds for a soak. Actual duration depends on
round completion time; use report duration rather than assuming 500 ms per round.
`LOAD_SAMPLES` also writes every edit delay to a JSONL file. `LOAD_RESET_HANDSHAKE=true`
resets the connection limiter in the disposable Redis, so `LOAD_ARRIVAL_MS` can be
lowered (100 was used on December 28).
`LOAD_REPORT` sets the JSON report path. Defaults are under `test-results/load/`.
Nonzero exit status means correctness failed or edit p95 exceeded the proposed
500 ms target. The target is configurable only by editing the test's policy.

## Real whiteboard UI

```powershell
$env:E2E_REDIS_URL='redis://127.0.0.1:16379/1'
# Optional if Playwright's bundled browser is not installed:
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE='C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:e2e:whiteboard
```

This runs on backend port 3103 and frontend port 4173. It draws with pointer
events, checks a late joiner's rendered shapes, draws offline and reloads.
Traces/screenshots are isolated under `test-results/browser-load/`. It does not
benchmark browser frame rate. Existing editor workflows remain available via
`npm run test:e2e`; stop the load backend first because they use port 3101.

After testing, stop the backend with Ctrl+C and run
`docker stop codecollab-load-redis`. The container automatically removes itself.

## Code execution

Needs Piston running (`npm run piston:up`). The script starts its own server on port
3101 and its own workers. It resets the per-user run limits in the test Redis, so
only point it at a disposable one. It takes about 5 minutes; run the modes one at a time.

```powershell
docker run -d --rm --name codecollab-exec-load-redis -p 127.0.0.1:16379:6379 redis:7.4-alpine
npm run build:server
$env:MODE='redis'; npm run test:load:execution
$env:MODE='inprocess'; npm run test:load:execution
docker stop codecollab-exec-load-redis
```

Output goes to `test-results/load/execution/`. `LOAD_WORKERS`, `LOAD_LEVELS`, `LOAD_SECONDS`
and `LOAD_OUT` change the workload. Results: `docs/EXECUTION-PERFORMANCE-2026-12-28.md`.

## Real Run button

A browser clicks Run and checks real Piston output, with the Redis queue and worker in
between. Needs Piston running (`npm run piston:up`) and the disposable Redis above.

```powershell
$env:E2E_REDIS_URL='redis://127.0.0.1:16379'
npm run test:e2e:execution
```

It starts its own server (3105), worker and frontend (4175). It is not part of
`npm run test:e2e` or CI, which have no Piston.

## External staging prerequisites

See `docs/STAGING-TEST-SETUP.md`. Real Clerk session tokens, HTTPS/WSS, an external
generator, monitoring and the chosen providers must be configured before making
deployment-capacity claims. Backend restarts and Redis fault injection are not
performed by this local script. Persisted-snapshot correctness is distinct from
durability across abrupt process or host failure.
