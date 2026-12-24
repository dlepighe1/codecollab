# Local traffic tests

`traffic.js` uses Grafana k6 HTTP and WebSocket APIs. It implements the minimal
Engine.IO v4 / Socket.IO exchange needed for development authentication, room
creation, presence updates, and acknowledged room checks. It is not a general
Socket.IO client or a Yjs load generator.

The suite only accepts localhost targets and uses `dev-k6-*` identities. Run it
against an isolated backend and Redis instance. Do not enable development auth
on a public deployment. Keep the existing rate limiters enabled.

Install [official k6](https://grafana.com/docs/k6/latest/set-up/install-k6/), or use
the portable executable under `test-results/k6/bin` downloaded during this run.
Commands below assume `k6` is on PATH. Create `test-results/k6` first.

```powershell
docker run -d --rm --name codecollab-k6-redis -p 127.0.0.1:16379:6379 redis:7-alpine
node scripts/build-server.mjs
$env:PORT='3101'
$env:DEV_MODE='true'
$env:NODE_ENV='development'
$env:REDIS_URL='redis://127.0.0.1:16379'
$env:EXECUTOR='disabled'
$env:PROFILE_STORAGE='redis'
$env:LOG_LEVEL='warn'
node --enable-source-maps dist-server/index.mjs
```

Start from a fresh shell without third-party provider environment variables. The
server command intentionally does not load `.env`. In a second terminal:

```powershell
New-Item -ItemType Directory -Force test-results/k6 | Out-Null
k6 run -e MODE=rooms -e VUS=20 -e SUMMARY=test-results/k6/rooms-20.json scripts/k6/traffic.js
k6 run -e MODE=http -e SUMMARY=test-results/k6/http.json scripts/k6/traffic.js
k6 run -e MODE=rooms -e VUS=50 -e STAGGER=0.6 -e HOLD_SECONDS=40 -e SUMMARY=test-results/k6/rooms-50.json scripts/k6/traffic.js
# Allow at least 30 seconds for the socket handshake bucket to refill.
k6 run -e MODE=rooms -e VUS=100 -e SUMMARY=test-results/k6/rooms-burst-100.json scripts/k6/traffic.js
```

HTTP traffic ramps through 1, 5, 20, and 50 requests/second over 100 seconds.
HTTP 429 is recorded separately from unexpected failures. A green HTTP run
therefore does not mean all requests were served: inspect `rate_limited`.
Room tests require >99% successful admission, p95 joins below 1 second, p95
checks below 500 ms, and at least 10 acknowledged checks per configured user
in aggregate. Payload checks must also pass >99%. The 100-user simultaneous
burst is expected to fail admission thresholds because the handshake limiter
allows only 30 initial connections from one IP, replenishing at 1/second.

Each user creates a separate room, checks it every second, and sends presence
updates. Rooms are deleted at session end where possible; the disposable Redis
container ensures failed-session state is also removed. Stop the test server
with Ctrl+C, then run `docker stop codecollab-k6-redis`.

JSON summaries contain measured percentiles, counts, checks and thresholds.
`BASE_URL`, `VUS`, `STAGGER`, `HOLD_SECONDS`, and `SUMMARY` are configurable.
This uses [k6 WebSocket timers and message handlers](https://grafana.com/docs/k6/latest/using-k6/protocols/websockets/).
