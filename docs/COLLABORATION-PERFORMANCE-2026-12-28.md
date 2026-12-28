# Live-editing load test: December 28, 2026

With 100 users in 25 rooms, 95% of edits reached teammates within **281 to 335 ms**, inside
the 500 ms target. With 250 users in 63 rooms it took **739 to 841 ms**, which misses it.
No edits were lost in any run. This is a single-laptop result, not a production capacity claim.

## Edit delay

Time from one person's edit to it appearing for each other person in the room.

| Users | Rooms | Run | Edits seen by peers | Median | p95 | p99 | Slowest | Over 500 ms | Target |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 100 | 25 | 1 | 4,500 | 106 ms | **281 ms** | 376 ms | 471 ms | 0% | Met |
| 100 | 25 | 2 | 4,500 | 127 ms | **335 ms** | 508 ms | 547 ms | 1.1% | Met |
| 250 | 63 | 1 | 11,190 | 409 ms | **841 ms** | 1,107 ms | 1,184 ms | 35.9% | Missed |
| 250 | 63 | 2 | 11,190 | 421 ms | **739 ms** | 899 ms | 1,097 ms | 35.4% | Missed |

The October 9 test measured 314 ms at 100 users and 662 ms at 250. Its runs overlapped other
work and users arrived more slowly, so small differences between the two are not meaningful.

## Data correctness

Every run passed all four checks: everyone in a room ended with the same text and whiteboard,
offline edits merged after reconnecting, Redis held the final state, and a freshly opened
document loaded it.

## Where the delay comes from

| During editing | 100 users | 250 users |
| --- | --- | --- |
| Server CPU, share of one core | 21 to 74% | 53 to 97% |
| Server event-loop delay, p95 per 5 s sample | 32 to 183 ms | 33 to 612 ms (mostly 350 to 430) |
| Load generator event-loop delay, p95 | 19 to 20 ms | 27 to 28 ms |

At 250 users the server's single main thread was often blocked for hundreds of milliseconds,
while the load generator stayed responsive. That points to the server, not the test, as the
main source of delay. The test does not show which server code is responsible; a CPU profile
at 250 users would.

## Method and limits

- `scripts/load/collaboration.mjs`, 15 rounds per run. In each round **every user edits at the
  same moment**: text, a whiteboard shape (add, move, delete) and presence. That is harsher
  than normal typing, where edits are spread out.
- Four users per room, 10 KiB of starting text. 250 users do not divide by four, so the last
  of the 63 rooms has two.
- Each run used a fresh server and an empty Redis, one run at a time.
- One server process built from `5352ae0`, whose server code is the same as `0a25a08`.
  Windows 11, Node 22.24.0, AMD Ryzen 7 PRO 5850U. Server, Redis and all simulated users
  shared the laptop.
- The per-IP connection limiter was reset while users joined, because they all share one
  address. Joining is not part of the edit delay.
- Delays are checked every 10 ms and include the simulated client's processing time.
- Development sign-in, code execution off. Not tested: internet latency, HTTPS, Clerk,
  browser rendering, several server instances, or long sessions.

## Files

Raw data is in [performance/2026-12-28-collaboration](performance/2026-12-28-collaboration/):

- `*-edits.jsonl.gz`: every edit seen by every peer, with round, room, writer, peer and delay
- `*-summary.json`: totals, correctness checks and load generator health
- `*-server.jsonl`: server CPU, memory and event-loop delay every 5 seconds
