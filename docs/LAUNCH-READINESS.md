# CodeCollab launch assessment — 2026-09-27

## September 27 deployment update

An authenticated editing-only showcase can now be configured without execution,
AI or whiteboard providers. See [the showcase deployment guide](SHOWCASE-DEPLOYMENT.md).
This does not make the current local environment a verified public deployment.

Added a non-root Docker image and compiled Node 22 server/worker builds; separate
frontend/backend production configuration gates; `/ready` release/capability
metadata; explicit disabled execution/AI states; build-time whiteboard exclusion;
graceful-drain protection; a compiled-server smoke test; Redis-backed restart
acceptance in CI; and a read-only deployed-artifact verifier. Clerk initialization
now holds the requested route while the existing session loads.

The build tools were updated and the dependency audit now reports zero vulnerabilities.
The earlier low esbuild advisory below is historical. Production no longer runs tsx.
Current local verification and remaining provider gates are recorded below.

### Current verification

- `npm run check`: TypeScript, 210 tests, frontend and compiled backend builds pass.
  Seven Redis contract tests are skipped because the local engine remains unavailable.
- Showcase Playwright configuration: four browser workflows pass, including explicit
  disabled Run/whiteboard, saved drafts and two-client editing/reload/reconnect.
- Standard development configuration: three browser workflows pass; the
  showcase-only case is intentionally skipped. Both configurations use development
  identities, so real Clerk sign-in still needs acceptance.
- `npm run test:release`: the compiled backend passes room editing, anonymous API
  rejection, disabled Run and disabled judging checks. This local run used memory;
  CI is configured for the Redis-backed persisted-restart branch, not yet observed.
- The local deployed-artifact verifier passes HTML/JS/CSS, readiness, disabled
  execution reporting and anonymous authorization checks. Local diagnostic mode
  correctly reports development identity, mock AI and memory storage; this is not
  proof of production Clerk, Redis or provider operation.
- Whiteboard-disabled build: no tldraw JavaScript or CSS chunk is emitted. The
  previously reported 1.65 MB / 501 KB gzip whiteboard JavaScript is omitted.
- Production dependency audit: zero reported vulnerabilities.
- Production preflight intentionally still fails against the existing local `.env`:
  missing Clerk keys, development flags, localhost URLs and incomplete profile
  configuration. Use `.env.showcase.example`; no local secrets were overwritten.
- Docker build and Redis restart/backup acceptance remain unverified locally.
  Docker Desktop launch was attempted; its Linux engine pipe remained unavailable.

### Deployment decision

The code and deployment assets are ready for a **configured showcase deployment
candidate**. It is not an already deployed or production-accepted service. Supply
Clerk, public HTTPS/WSS domains and durable Redis; pass Docker/CI and the real-account
checklist before sharing the URL. Execution, grading, AI and whiteboard can remain
explicitly disabled. A full public product still requires real-provider acceptance,
verified backup restore, monitoring/support and a data retention/deletion process.

The following assessment retains the full-product requirements and scaling limits.

## Decision

**Do not open a public production launch yet.** The local editor and challenge
workflows have been repaired and browser-tested. Production services, credentials,
data recovery and multi-instance behavior still need acceptance. Start with one
backend instance and a controlled beta after the gates below pass.

This report supplements DEPLOYING.md and supersedes the old claim that the checkout
has no distributed adapters. It does not certify an arbitrary user capacity.

## Implemented in this pass

| Area | Change and user outcome |
| --- | --- |
| Editor | CodeMirror initializes from Y.Text, uses Yjs undo, and retains the existing document/file lifecycle fixes. Templates and real edits survive switching and reopening. Run waits for synchronization acknowledgement; closing with pending edits warns the user. |
| Shared documents | One persisted CRDT seed prevents duplicate templates on simultaneous loads. Snapshot writes merge under a shared lock instead of replacing other writers' edits. Unsaved documents remain in memory and retry storage after the last client leaves; another room saving cannot hide this failure. Failed live document reads refuse stale execution. Shared deletion tombstones suppress late writes after a room ends. Socket reconnect explicitly rejoins membership and event subscriptions. |
| Authorization | Membership is checked on incoming collaboration messages. Kicks and room deletion revoke document connections locally and send revocation events across the Socket.IO adapter. Production local-auth hydration requires explicit development mode. |
| Readiness | Run is disabled when backend readiness or synchronization is unavailable; failed document saving has a recovery message. Supported runtime versions/IDs are checked. Profiles and durability appear in readiness. Upstream probes share in-flight work and cache results. Incomplete production Supabase configuration fails at startup. |
| Challenges | One real Two Sum slice: statement, example, stdin/stdout contract, starter code, server-saved draft, revision conflict detection, eight server-only checks, isolated executor calls, correctness scoring and best-result persistence. Mock/offline execution cannot produce a score. |
| Usage | Only live AI calls count as provider-backed usage. Foreground room activity counts distinct UTC minute buckets across tabs/instances; the UI calls this a sampled metric, not a precise timesheet. |
| Mobile | Home/account controls have accessible names; compact controls have 44px touch targets. File rows are keyboard-operable, with named rename/action controls. 390px browser check passes without horizontal overflow. |
| Performance | Language parsers load individually on demand. The language metadata chunk is about 1.84 KB minified; parser chunks remain separate. Whiteboard stays lazy-loaded (about 1.65 MB minified / 501 KB gzip). Terminal history is bounded to 500 lines. |
| Resource limits | Eight concurrent in-process executions; 100 pending requests per web process; atomic Redis admission caps the waiting queue at 100. Challenge submissions have per-user rate/daily limits. Provider requests have time/memory limits; collaboration WebSocket payloads are capped at 2 MB. |
| Security/operations | Distributed locks reject mutations if Redis is unavailable; production shared rate limiting fails closed. Docker Redis/Piston ports bind to loopback. Compatible dependency security updates applied. Production whiteboard license configuration added. |
| Verification | Playwright regression suite and Redis-backed CI checks added. `npm run preflight` validates production configuration without printing secrets. |

## Evidence and limits

- TypeScript, 201 unit/server tests and the production build pass. Seven live
  Redis contract tests are skipped locally.
- The final Vite production preview serves HTML, its referenced JavaScript and
  CSS with HTTP 200 and the expected content types (local port 4180).
- Three browser workflows pass: template and real-keyboard edits; switching and
  reopening and intentionally empty files; two-client synchronization and offline reconnect; mobile readiness
  gating; challenge statement and draft reload. The browser suite uses mock
  execution and development identities. It is not Clerk or real-executor evidence.
- Multiplayer smoke passes presence, palette/notifications, files, language
  enforcement, approval/denial, four-person capacity, and the execution contract
  against a mock backend.
- Challenge HTTP tests cover auth, hidden-check separation, user isolation,
  conflict detection, server-side scoring, retained completion and unavailable
  execution. The evaluator is tested with injected results; live Piston/Judge0
  execution remains a launch gate.
- Persistence regressions cover failed-save retention, retrying the latest document
  after storage recovery, canonical seeding, merging snapshots and deletion tombstones.
  AI usage tests distinguish live, mock and disabled providers.
- High/moderate npm advisories were resolved. One low esbuild advisory remains in
  tsx's dependency: GHSA-g7r4-m6w7-qqqr concerns its Windows development server.
  This application uses tsx to transform server TypeScript, not to expose esbuild's
  development server. Do not expose development servers publicly; track the upstream fix.
- Docker Desktop was launched, but its Linux engine pipe remained unavailable;
  Redis/Piston containers could not be started. No live Redis, worker-loss,
  process-restart recovery, or two-backend acceptance result is claimed.

## Required before inviting production users

1. **Provision durable services.** Run a long-lived Node backend, persistent Redis
   with private networking/TLS and no eviction of durable keys, and an isolated
   Piston or Judge0 executor. Install all versions/IDs in the executor mappings.
   Piston is privileged: put it on a separate private execution host with no app
   credentials, blocked outbound network, resource limits, monitoring and patched
   host/container images. Loopback Docker bindings are local defaults, not a full
   production isolation boundary.
2. **Configure real identities and profile storage.** Set server Clerk secret and
   frontend publishable key; disable both DEV_MODE flags. Set exact HTTPS origins,
   HTTPS API and WSS collaboration addresses. For Supabase, supply server
   SUPABASE_URL plus SUPABASE_SECRET_KEY and apply the existing migrations.
   VITE_SUPABASE_URL alone does not configure the backend. Alternatively use the
   supported Redis profile driver with durable Redis and backups. Challenge drafts
   and results are currently stored in Redis even when profiles use Supabase.
3. **Resolve whiteboard licensing.** Set VITE_TLDRAW_LICENSE_KEY to a valid key
   for the intended production domain/use. Current tldraw documentation requires
   a trial, commercial or hobby license for production; default use is development
   only. See [tldraw licensing](https://tldraw.dev/community/license).
4. **Choose AI availability.** Set OpenRouter credentials and budget limits for
   live AI, or keep AI disabled and communicate that limitation. Test streaming,
   provider failures, quota exhaustion and account entitlements before advertising AI.
5. **Pass staging acceptance.** In fresh browsers with two real accounts: sign in,
   create/join, type/switch/reopen, disconnect/reconnect, verify kicks/denials,
   edit whiteboard, run each language, submit correct and wrong challenge solutions,
   confirm saved results, and save/reload settings. Exercise executor and Redis
   outages and recovery. Confirm `/ready` is 200 with expected capabilities.
6. **Prove recovery and operations.** Back up and restore a populated Redis/database;
   restart/terminate the backend with edits in flight and measure loss. Add external
   readiness/uptime alerts, error reporting, execution queue/worker alerts, spending
   alerts, a rollback procedure, and a support contact. Define code retention,
   account/data deletion and AI data-transfer disclosures before collecting real data.
7. **Run gates against the release artifact.** `npm ci`, `npm run check`,
   `npm run audit:prod`, `npm run test:e2e`, `npm run preflight`. CI provides an
   isolated Redis database for contract/browser tests. Never point REDIS_TEST_URL
   at real data: the existing contract suite flushes that database.

The local preflight currently fails for missing Clerk keys, missing tldraw key,
development mode, incomplete server Supabase configuration and localhost/HTTP URLs.
These are configuration/service gaps, not something a successful build resolves.

## System design and scaling assessment

```mermaid
flowchart LR
    B[Browser] --> CDN[Static frontend / CDN]
    B --> API[Node HTTP and Socket.IO]
    B --> Y[Hocuspocus / Yjs]
    API --> R[(Private persistent Redis)]
    Y --> R
    API --> P[(Profiles: Redis or Supabase)]
    API --> Q[Bounded execution queue]
    Q --> W[Execution workers]
    W --> E[Isolated Piston or Judge0]
    API --> AI[OpenRouter]
```

**Initial deployment:** one Node backend serves HTTP, Socket.IO and Hocuspocus;
static frontend lives on a CDN; Redis and execution are separate services. Start
with an invite-only beta and measure actual concurrency before selecting capacity.
Browser availability and durable saving are different signals: a sync ACK means
the server received an update, not that the storage device committed it.

**Changes applied now:** shared admission/tree locks, socket adapter and Hocuspocus
Redis extension already existed. This pass fixes unsafe lock fallback, duplicate
seeding and stale snapshot replacement, adds distributed revocation/deletion
signals, bounds execution pressure, coalesces probes and limits frontend memory.
These address concrete correctness and resource issues without adding new services.

| Pressure or remaining flaw | Scaling decision / acceptance requirement |
| --- | --- |
| More execution demand | Enable EXEC_WORKER and add workers independently of web instances. Watch queue length, wait time, completion time, provider throttles and rejected work. A challenge consumes eight executions; size budgets accordingly. At-least-once recovery can repeat execution. Keep programs isolated from external side effects. |
| More connected rooms | Add Node instances only with MULTI_INSTANCE=true everywhere, shared Redis and matching configuration. Use sticky sessions if HTTP polling remains enabled. Exercise two instances, reconnect, Redis loss and simultaneous first joins. The Redis adapter has no automatic connection-state recovery. [Socket.IO documentation](https://socket.io/docs/v4/redis-adapter/) |
| Redis/storage outage | Locks and production request limits fail closed. Pub/Sub can still lose events during an outage; require full room rehydration and distributed revocation recovery testing. Do not equate the implemented adapter with verified HA. |
| Long lock-holder pause | Locks have a finite lease without storage fencing. A stalled holder can outlive that lease. Before claiming multi-instance fault tolerance, introduce fencing/atomic compare-and-write or room ownership and test process pauses and failover. Lease renewal alone is insufficient. |
| Abrupt crash during edits | Snapshot persistence is still debounced up to 10 seconds, plus Redis's own persistence window. Graceful flushing and merged snapshots help but do not provide zero-loss durability. Add an acknowledged durable update log and replay/compaction if that is a product requirement. [Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) |
| Very large documents/whiteboards | Per-message bounds do not cap total CRDT history or asset size. Track room bytes and heap per document. Add total room quotas and an object-store asset pipeline before large boards/uploads; do not put large media blobs into Redis snapshots. |
| Snapshot and Pub/Sub traffic | Current document saves merge entire snapshots; this costs CPU and Redis bandwidth proportional to room history. Measure update throughput, snapshot bytes and save latency. Move to append-only updates + periodic compacted snapshots when measurements justify it. |
| Worker recovery semantics | The existing list/reaper queue uses enqueue age rather than a fenced worker lease. Delayed jobs and false-positive reaping can waste work. Before heavy execution traffic, move to acknowledged queue leases/Streams or a mature queue implementation; test worker crash and duplicate delivery. |
| Long-lived personal data | Redis stores challenge drafts/results without a user-facing account-deletion lifecycle. Define retention/export/deletion before broad launch. A relational submissions table becomes appropriate for history, auditability or reporting; avoid duplicating sources of truth prematurely. |
| Mobile initial whiteboard cost | Keep lazy loading. Profile low-end devices and real network conditions before replacing tldraw or cutting tools. Moving bytes into differently named chunks alone would not reduce download cost. |

**Measure before expanding:** active rooms and sockets per node; event-loop lag;
heap and document sizes; p95/p99 edit delivery and save latency; Redis errors and
command latency; queue depth/age; execution timeout and rejection rate; provider
spend. Establish a staging baseline and alert thresholds from that baseline. No
throughput/load test in this pass establishes support for hundreds or thousands
of concurrent users.

**Release scope:** one complete challenge, shared coding rooms, optional licensed
whiteboard and optional live AI. Generated challenges, rankings, paid billing,
enterprise compliance and guaranteed high availability are outside the verified scope.
