# Deploying CodeCollab for $0

Verified August 2026. Free tiers change without notice — re-check the linked pricing
pages before you commit. For the paid production topology, see [DEPLOYING.md](../DEPLOYING.md).

## What this stack actually needs

CodeCollab is not a single container you can push to a serverless platform. It needs
four things running at once:

1. **Static frontend** — a built Vite bundle. Trivially free anywhere.
2. **Long-lived Node process** — Socket.IO *and* Hocuspocus hold WebSockets open. This
   rules out every serverless/function platform.
3. **Redis** — rooms, memberships, quotas, Yjs snapshots. The server refuses to boot in
   production without it (`ALLOW_IN_MEMORY_STORE` exists only for throwaway demos).
4. **A code executor** — Piston or Judge0. Piston needs a **privileged container**, so
   it cannot run on AWS Fargate, Cloud Run, or most managed container platforms. It
   needs a real VM or a real Docker host.

Requirement 4 is what makes "just deploy it free" awkward. The two routes below solve
it differently.

---

## Route A — Oracle Cloud Always Free VM (recommended)

**Cost: $0/month, indefinitely. No sleep, no cold starts, real disk persistence.**

Oracle's Always Free tier includes an Ampere ARM VM. As of **June 15 2026** the
allowance was quietly cut from 4 OCPU/24 GB to **2 OCPU / 12 GB RAM** — still far more
than this stack needs, and still genuinely free rather than credit-funded.

```
Vercel (free)            Oracle Always Free ARM VM (2 OCPU / 12 GB)
  static frontend  ──────►  Caddy (TLS, auto Let's Encrypt)
                              ├── Node API  (Socket.IO + Hocuspocus)
                              ├── Redis     (appendonly yes, on the VM's disk)
                              └── Piston    (bound to 127.0.0.1 only)
Clerk (free tier)  ─────►  auth
Supabase (free, optional) ► profiles/settings/usage
```

### Setup

1. **Create the VM.** Oracle Cloud → Compute → Instance. Pick an
   `VM.Standard.A1.Flex` shape (2 OCPU, 12 GB), Ubuntu 24.04. Your **home region is
   permanent** and Always Free resources only exist there, so pick one with A1
   capacity. "Out of capacity" is common — retry, or script the create call.
2. **Open only 80/443** in the VCP security list *and* in `iptables`/`ufw` on the
   instance (Oracle images ship with restrictive local firewall rules of their own).
   **Never open 6379 or 2000.**
3. **Install Docker + Node 22**, clone the repo, `npm ci` and `npm run build:server`.
4. **Redis:** `npm run redis:up`. Set a password in `docker/redis/.env` and change the
   port mapping to `127.0.0.1:6379:6379` so it is unreachable from outside the box.
   The compose file already enables `appendonly yes`, so rooms survive reboots.
5. **Executor.** The official Piston image is amd64-only, so on an ARM VM you have
   three choices, in order of preference:
   - Use a **cloud Judge0** free tier (`EXECUTOR=judge0`) — no privileged container at
     all, and the safest option for anything public. Free tiers are rate-limited.
   - Run Piston under **QEMU emulation** (`--platform linux/amd64`). It works and it is
     slow; compile-heavy languages (Java, C++) will feel it.
   - Use a **community arm64 Piston build**. It is not maintained by upstream, and you
     would be handing untrusted user code to a third-party image — read it first.

   Whatever you pick, bind it to `127.0.0.1` and set `PISTON_API_URL` /
   `JUDGE0_API_URL` to the loopback address.
6. **TLS + routing.** Caddy in front, one hostname, proxying `/` to the Node process.
   Caddy proxies WebSockets with no extra configuration.
7. **Keep it running:** a `systemd` unit with `Restart=always` for `npm start`.
8. **Frontend** on Vercel (free), pointing `VITE_SOCKET_URL` and `VITE_HOCUSPOCUS_URL`
   at the Caddy hostname. Set `ALLOWED_ORIGINS` on the VM to that exact origin.

### Why this one

- No spin-down, so a collaboration session is never interrupted by a cold start.
- Redis persists to disk, so a reboot does not wipe every room.
- A plain VM is the one place Piston's privileged container is actually allowed.
- Nothing here is credit-funded, so there is no cliff in six months.

### What you are accepting

- One box, one availability domain. A VM failure is total downtime.
- You own patching, backups (`redis-cli BGSAVE` off-box on a cron), and TLS renewal
  monitoring.
- Oracle reclaims idle Always Free compute. Real traffic prevents that; a totally idle
  instance may be flagged.
- Oracle changed the allowance once with no announcement. Assume it can happen again.

---

## Route B — Render + Vercel (fastest to stand up)

**Cost: $0/month. Accepts real limitations.**

- **Frontend:** Vercel free.
- **Backend:** Render **free web service** — 750 instance-hours/month per workspace,
  which covers one service running continuously. It spins down after 15 minutes with
  no inbound traffic, and spin-up takes about a minute. Render now counts **WebSocket
  messages** as activity, so a live session keeps the service awake; the cost lands on
  the *first* visitor after an idle period.
- **Redis:** Render **free Key Value** — 25 MB, 50 connections, and **no persistence**.
  A restart loses every room, snapshot, and quota counter. The app degrades correctly
  (`/health` reports 503, rooms simply vanish) but it does lose data.
- **Executor:** not solvable on Render's free tier. Use a cloud Judge0 free tier.

Set `render.yaml`'s `plan: starter` to `free` for this route, and keep
`MULTI_INSTANCE=false`.

### Use this when

You want a shareable URL today and can live with "rooms may disappear on restart."
It is a demo topology, not a beta topology.

---

## What is *not* free

- **AWS.** New accounts (from 15 July 2025) get $100 in credits plus up to $100 more,
  under a Free Plan that lasts six months or until the credits run out. That is a trial,
  not a free tier. After it, one small always-on setup realistically runs **$35–60/month**
  before Clerk, Supabase, or an execution provider. Fargate has no permanently-free
  container allowance, and **cannot run Piston at all** — privileged containers are not
  supported there.
- **Fly.io.** No longer has a standing free allowance.
- **Anything serverless** (Vercel Functions, Cloud Run scale-to-zero, Lambda). The
  backend holds WebSockets open; it is the wrong shape entirely.

## Free tiers for the supporting services

| Service | Free tier | Watch out for |
| --- | --- | --- |
| Clerk | Free tier covers a small MAU count | Production instance needs a domain you own |
| Supabase | Free project | **Pauses after ~1 week of inactivity.** Optional here — the app falls back to the Redis store, so a paused project silently means profiles/settings stop persisting. The server reads `SUPABASE_URL`, not `VITE_SUPABASE_URL`. |
| OpenRouter | Free models, ~20 req/min and ~50 req/day shared | Not a capacity plan. AI features will be flaky. |
| Judge0 (RapidAPI/Sulu) | Small free request quota | Test all six languages before inviting anyone |

## Before you share the URL either way

- `DEV_MODE=false`, `ALLOW_IN_MEMORY_STORE=false`, `ALLOW_MOCK_EXECUTOR=false`,
  `QUOTA_FAIL_OPEN=false`, `DEFAULT_PLAN=free`.
- `ALLOWED_ORIGINS` is the exact frontend origin, no trailing slash, no localhost.
- `curl /ready` returns `ok: true` with every dependency green.
- The executor port is **not** reachable from the internet. Check from another machine,
  not from the box itself.
- Run the acceptance checklist in [DEPLOYING.md](../DEPLOYING.md#8-production-acceptance-checklist).

## Sources

- [Oracle free tier limits cut to 2 OCPU/12 GB (InfoQ, July 2026)](https://www.infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)
- [Render: Deploy for Free](https://render.com/docs/free)
- [Render: free web services stay active on WebSocket messages](https://render.com/changelog/free-web-services-now-remain-active-while-receiving-websocket-messages)
- [Render Key Value docs (free plan: 25 MB, no persistence)](https://render.com/docs/key-value)
- [Piston (engineer-man/piston)](https://github.com/engineer-man/piston)
