# Collaboration testing results — October 9, 2026

The highest tested load meeting the proposed p95 edit-propagation target of
500 ms was **100 users**. At 250 users, data-correctness checks still passed,
but p95 edit and whiteboard-record propagation exceeded that target. This is
local evidence for this synthetic workload, not a production capacity claim.

## Measured results

| Connected users | Rooms | Peer edit observations | Edit p95 | Whiteboard record p95 | Correctness | Edit target |
| --- | --- | --- | --- | --- | --- | --- |
| 25 | 7 | 1,080 | 132 ms | 121 ms | Passed | Passed |
| 50 | 13 | 2,190 | 191 ms | 202 ms | Passed | Passed |
| 100 | 25 | 4,500 | 314 ms | 291 ms | Passed | Passed |
| 250 | 63 | 11,190 | 662 ms | 660 ms | Passed | Failed |

The retained 25-user baseline is a repeat run; the earlier 25-user run measured
84 ms edit p95 and 91 ms whiteboard p95. The repeat overlapped browser checks and
the earliest arrivals of the 250-user run. Browser checks also overlapped parts
of the 50/100-user runs. Browser processes and the generator shared the laptop,
so these values should not be treated as isolated backend benchmarks.
All 250 users were present for its editing phase after the 25-user run ended.

One additional four-user run used a 100 KB document and a local TCP proxy that
delayed each stream chunk by 75 ms in each direction. Correctness passed; edit
p95 was **740 ms**, whiteboard-record p95 **736 ms**, awareness p95 **829 ms**,
and reconnect time **721 ms**. The test exited nonzero because it exceeded the
500 ms edit target. Chunk delay adds queueing and is not calibrated packet-level
internet delay, jitter, loss or TLS overhead.

## Workload and environment

- Current backend rebuilt before testing; one process, Node 22.15.0.
- Windows laptop, AMD Ryzen 7 PRO 5850U, 16 logical CPUs.
- Redis 7 Alpine in disposable Docker, isolated loopback port 16379.
- Development authentication, Redis profiles, disabled execution, mock AI.
- Up to four users per shared room; 10 KiB initial editor text in each room.
- New users arrive 1.1 seconds apart, respecting the existing socket limiter.
- Fifteen rounds of concurrent writing after every client synchronizes.
- Each participating writer adds unique text, creates/moves/deletes a record in
  the app's `tldraw` Y.Map, and updates awareness. Every remote peer is checked.
- Partial final rooms are included. A singleton room has no peer observations.
- Durations including arrivals, workloads and correctness checks: approximately
  44 seconds (25), 74 seconds (50), 138 seconds (100), 328 seconds (250).
- Reported latency uses the generator's monotonic clock and 10 ms polling.
  It includes observation scheduling and processing. Whiteboard initial receipt
  is observed after text receipt, so it can be an upper bound rather than the
  first possible rendering time.

## Correctness verified

At each ladder step all checked clients reached matching text and board state.
One client in each non-singleton room disconnected its document transport,
edited text and board state offline, then reconnected and converged with peers.
Socket.IO membership remained connected during this document-only interruption.
All rooms' persisted Redis Yjs snapshots were decoded and compared with final
client state. Fresh Y.Docs then hydrated the same state via Hocuspocus.

This verifies the exercised changes reached peers and saved snapshots; it does
not prove durability through Redis/host failure or an abrupt backend crash.
Reconnect samples were sequential per room, not a simultaneous reconnect wave.
The raw JSON `pass` field denotes correctness; `latencyTargetPassed` records the
separate edit target. Both are needed for a passing process exit code.

## Browser results

Two real Chrome/Playwright scenarios passed against a separate local backend
using Redis database 1:

1. Actual pointer drawing reached a late joiner; another drawing made offline
   merged after reconnect; both rendered after page reload. No page errors.
2. Existing editor workflow: real typing synchronized, separate file contents
   survived switching and reopen, offline edits merged, and an empty document
   remained empty after reload.

The whiteboard scenario needed a longer initial timeout for cold frontend module
loading. Browser checks establish the exercised workflows, not animation frame
rate, accessibility conformance or performance on mobile hardware.

Backend build, application TypeScript checking, standalone test/config TypeScript
checking, and JavaScript syntax checks passed. No production feature source was
changed; package scripts and test/configuration/documentation files were added.

## Interpretation and pending evidence

The 250-user slowdown is observed end-to-end. Backend and generator run on the
same machine, and continuous resource instrumentation was added after these
runs, so the cause cannot yet be assigned to CPU, Redis or generator scheduling.
Repeat on separate machines with the prepared resource sampler before deciding
whether to resize, optimize or introduce more backend instances.

Pending: public HTTPS/WSS, real Clerk sessions/refresh, distributed source IPs,
packet loss/jitter, provider-backed execution and AI, long soak tests, backend
restarts, Redis outages, and a multi-instance correctness test. Staging accounts
and endpoints do not exist yet; no cloud capacity or live-provider result is
claimed.

## Reproduction and artifacts

- [Local commands and workload](../scripts/load/README.md)
- [Staging setup and recommended budget](STAGING-TEST-SETUP.md)
- [Collaboration harness](../scripts/load/collaboration.mjs)
- [Whiteboard browser scenario](../e2e/whiteboard.spec.ts)
- [Retained raw measurements](performance/2026-10-09/)

Raw measurements were copied from `test-results/load/` into the dated directory
above so browser-output cleanup will not remove them. Browser failure traces and
screenshots are under `test-results/browser-load/`; reruns replace that output.
The dedicated load backend and disposable Redis were stopped after testing.
