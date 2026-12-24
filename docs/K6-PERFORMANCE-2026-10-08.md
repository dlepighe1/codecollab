# Local k6 performance results — October 8, 2026

The current backend handled 50 concurrent Socket.IO sessions across 50 separate
rooms with no unexpected failures in this short local test. This is a tested
load level, not a maximum-capacity estimate or production readiness claim.

## Environment

- Grafana k6 2.3.0, portable official Windows executable.
- Windows, Node 22.15.0, AMD Ryzen 7 PRO 5850U, 16 logical CPUs, 15.31 GiB RAM.
- Current backend freshly bundled with esbuild; one instance on port 3101.
- Disposable Redis 7 Alpine in local Docker, exposed only on loopback port 16379.
- Development authentication; Redis profile storage; code execution disabled;
  AI mock mode. No external provider requests were part of the workload.
- Load generator, backend and Redis share one machine. Local networking excludes
  internet latency, TLS, hosting resources and reverse-proxy behavior.
- The API ramp and 50-session test overlapped. The 20-session and 100-connection
  burst runs were separate from each other and from that overlap.

## Results

| Workload | Outcome | p95 room join | p95 room check |
| --- | --- | --- | --- |
| 20 simultaneous arrivals; ~21-second sessions | 20/20 admitted; 400/400 checks passed | 358 ms | 16 ms |
| 50 arrivals spaced 0.6 seconds apart; ~41-second sessions | 50/50 admitted; 2,000/2,000 checks passed | 93 ms | 20 ms |
| 100 simultaneous arrivals; ~21-second admitted sessions | 30 admitted, 70 explicitly rate limited; 600/600 checks passed | 794 ms for admitted users | 13 ms |

Each admitted session created a room, received room state, sent one presence
update and one acknowledged room existence check per second, then requested
room deletion. These are separate-room sessions, not multiple users sharing
one document. The 50-user run sustained all 50 connected sessions for roughly
11 seconds after its gradual arrival period. Gradual arrivals and a warm
backend explain why its joins need not be slower than the initial 20-user burst.

The HTTP ramp generated **2,269 authenticated GET /api/challenges requests** over
100 seconds, plus one setup health request:

- 305 HTTP 200 responses; 1,964 HTTP 429 responses (**86.56% rate limited**).
- Successful-request p95 **24.10 ms**, median **14.55 ms**, max **138.05 ms**.
- No unexpected statuses or failed response-content checks; no dropped iterations.
- Offered traffic peaked at 50 requests/second; overall HTTP rate including setup
  was 22.69 requests/second. This is not successful application throughput.

Normal room and HTTP test thresholds passed. The 100-connection burst exited
with code 1 because admission success and acknowledged-check count thresholds
failed; all 70 rejected sessions reported `rate limited`, with no unexpected
errors. This confirms the existing 30-token per-IP socket handshake burst guard.
The HTTP results likewise reflect the 120-token burst / 2 requests per second
per-IP policy, not an observed CPU or Redis saturation point.

Backend working set sampled immediately before the final burst was approximately
73.9 MiB, with a process peak of 105.4 MiB since startup. This is a single process
sample, not continuous resource profiling or a memory-leak assessment. Redis and
the load generator are excluded from those figures.

## Implications and remaining measurements

The tested room metadata and presence paths stayed responsive at 50 local
concurrent sessions. A sudden reconnect wave from users sharing one public IP
can reject connections even when the backend has spare capacity. Evaluate that
policy against campus/office NAT traffic before adjusting it; these results do
not justify disabling protections.

These runs do not measure Yjs text edits, Hocuspocus persistence throughput,
multi-user room fan-out, whiteboard updates, real Clerk verification, code
execution, AI, frontend rendering, reconnect correctness or long-running leaks.
The next useful capacity test is distributed realistic user traffic in staging,
including shared-document edits and actual enabled dependencies, with server
CPU/event-loop, Redis and latency monitoring. A longer soak is also needed.

## Reproduction and evidence

See [scripts/k6/README.md](../scripts/k6/README.md) and
[traffic.js](../scripts/k6/traffic.js). Local raw k6 summaries are saved in the
ignored `test-results/k6/` directory as `http.json`, `rooms-20.json`,
`rooms-50.json` and `rooms-burst-100.json`. The portable binary is also there.
No application source was changed for this test. The test backend and disposable
Redis container were stopped after collection.
