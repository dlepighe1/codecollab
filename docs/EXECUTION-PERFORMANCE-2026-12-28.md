# Code execution load test: December 28, 2026

Real programs run through the whole path: Socket.IO `execute-code`, Redis queue,
worker, self-hosted Piston and back. Every accepted run returned the right output
(2,169 of 2,169). Eight workers completed about 9 to 10 runs per second with 50 users
pressing Run continuously. This is a single-laptop result, not a production capacity claim.

## Redis queue (`EXEC_WORKER=true`)

Runs per second, and time from pressing Run to seeing the result. The 50-user levels
were run twice; both values are shown (first / repeat).

| Workers | Users | Runs/s | Median | p95 |
| --- | --- | --- | --- | --- |
| 1 | 10 | 2.8 | 3.1 s | 4.2 s |
| 2 | 10 | 4.2 | 2.1 s | 4.0 s |
| 4 | 10 | 10.2 | 0.8 s | 2.0 s |
| 8 | 10 | 13.0 | 0.5 s | 1.8 s |
| 1 | 50 | 2.8 / 2.4 | 15.8 / 17.5 s | 18.3 / 22.2 s |
| 2 | 50 | 2.9 / 4.4 | 15.8 / 10.2 s | 18.7 / 12.0 s |
| 4 | 50 | 8.1 / 7.4 | 5.7 / 6.0 s | 7.0 / 7.6 s |
| 8 | 50 | 10.2 / 9.2 | 4.3 / 5.0 s | 6.6 / 7.0 s |

Burst of 150 runs at once with 8 workers: 100 completed and 50 got the "busy" message,
in both runs. That matches the 100-run limit in `execQueue.ts`. Queue, processing and
dead lists were all empty afterwards.

## Default mode (no worker)

The server calls Piston itself, at most 8 runs at a time, and refuses the rest.
Users who were refused tried again after 250 ms.

| Load | Completed | Refused as busy | Runs/s | Median | p95 |
| --- | --- | --- | --- | --- | --- |
| 10 users | 250 | 82 | 16.2 | 0.3 s | 1.5 s |
| 50 users | 130 | 1,174 | 7.9 | 0.5 s | 3.3 s |
| 150 at once | 8 | 142 | n/a | 0.4 s | 1.1 s |

Times cover completed runs only, so they leave out the time users spent being refused.

## What it shows

- Each worker handles one run at a time, so worker count sets the speed. One worker
  leaves 50 busy users waiting 16 to 17 seconds. Going from 4 to 8 workers helped less
  (about 24%), when Piston was using up to 11.5 of the 16 logical CPUs.
- The queue's benefit is absorbing bursts, not raw speed. It makes users wait where the
  default mode turns them away.
- Java is the slow language: about 1 second alone, against 0.1 to 0.15 for Python and
  JavaScript.

## Method and limits

- Commit `0a25a08` plus the test script. Windows 11, Node 22.24.0, AMD Ryzen 7 PRO 5850U,
  16 logical CPUs. Docker VM with 1.9 GB of memory. Server, workers, Redis, Piston and
  the load generator shared the machine.
- Each user had their own room and program: 40% Python, 40% JavaScript, 20% Java, each a
  200,000-step loop printing a line unique to that user.
- Each level lasted 15 seconds plus the time for the last runs to finish. Levels have
  51 to 206 completed runs in queue mode, so treat p99 values as rough.
- **Per-user limits (5 runs/min, 50/day) were reset before every run** to reach the queue's
  own limits. Real users would hit those first. The connection limit was reset during setup.
- Development sign-in. Not tested: internet latency, Clerk, a worker or Redis crash
  mid-run, long soaks, or heavy and memory-hungry programs.

## Files

Raw data is in [performance/2026-12-28-execution](performance/2026-12-28-execution/), with the
second run in `repeat/`: `*-runs.jsonl` has one line per run, `*-summary.json` the totals,
and `*-samples.jsonl` Piston CPU, memory and queue length.
The script is [scripts/load/execution.mjs](../scripts/load/execution.mjs).
