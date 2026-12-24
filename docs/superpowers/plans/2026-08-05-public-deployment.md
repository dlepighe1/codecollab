# Public Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put CodeCollab on a public URL with real Clerk auth, where invited testers can exercise every feature — collaboration, whiteboard, code execution, AI, and persisted profiles.

**Architecture:** Static frontend on Vercel; the Express + Socket.IO + Hocuspocus backend as a single long-lived Render web service; Redis and the Piston executor co-located on one Oracle Cloud Always Free VM reachable only from the backend; Supabase for profile persistence; OpenRouter for AI.

**Tech Stack:** Vercel, Render, Oracle Cloud Infrastructure (Ampere ARM), Docker Compose, Redis 7, Piston, Supabase, Clerk, OpenRouter.

**Spec:** `docs/superpowers/specs/2026-08-05-public-deployment-and-whiteboard-sync-design.md` (Part 2)

**Prerequisite:** The whiteboard sync plan (`2026-08-05-whiteboard-yjs-sync.md`) should be complete and merged first, so the deployed build has a working canvas.

## Global Constraints

- **`DEV_MODE=false` and `VITE_DEV_MODE=false` in production, without exception.** With dev mode on, any visitor can claim any identity by typing an email, and the CORS allowlist silently accepts any localhost origin.
- **Piston port 2000 and Redis port 6379 must never be reachable from the public internet.** Piston has no authentication of its own — an open port 2000 is arbitrary remote code execution on your VM.
- **`SUPABASE_SERVICE_ROLE_KEY` and `CLERK_SECRET_KEY` are backend-only.** Never give either a `VITE_` prefix; every `VITE_` variable is compiled into the public JavaScript bundle.
- **One backend instance only.** Several call sites assume a single node (`io.sockets.sockets.get`). Do not enable autoscaling.
- **Third-party dashboards change.** Where a step names a dashboard location, treat it as a hint and navigate by intent. If a free tier no longer offers what a step assumes, stop and report rather than substituting a paid tier.
- **Commit each task, never push.** Work happens on the `feat/whiteboard-sync-and-deploy` branch. Push and merge to GitHub are the user's alone — never run `git push`.
- **Stage only the files your task lists.** The working tree carries ~49 unrelated uncommitted files from other in-flight work. Never run `git add -A` or `git add .` — stage each path explicitly.
- **Tasks 3–7 and 10 are executed by the user, not by an agent.** They require card-gated signups, dashboard access, and live secrets. An agent runs Tasks 1, 2, 8, and 9 only.
- **Secrets never enter the repository.** Every credential in this plan is set in a hosting dashboard or on the VM, never in a tracked file.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `server/lib/entitlements.ts` | **Modify.** Add `defaultPlan()`, reading and validating `DEFAULT_PLAN`. Single source of the plan fallback. |
| `server/__tests__/entitlements.test.ts` | **Create.** Tests for `defaultPlan()`. |
| `server/services/profileRepo.ts` | **Modify.** Replace five `'free'` literals with `defaultPlan()`. |
| `server/auth.ts` | **Modify.** Replace two `'free'` literals with `defaultPlan()`. |
| `package.json` | **Modify.** Add `start` script; move `tsx` to `dependencies`. |
| `docker/oracle/docker-compose.yml` | **Create.** Redis + Piston for the VM, bound to the private interface. |
| `docker/oracle/README.md` | **Create.** VM provisioning and firewall runbook. |
| `.env.example` | **Modify.** Document `DEFAULT_PLAN`. |
| `DEPLOYING.md` | **Create.** The full deployment runbook and environment-variable reference. |

---

## Task 1: Consolidate the plan fallback behind `DEFAULT_PLAN`

**Files:**
- Modify: `server/lib/entitlements.ts`
- Create: `server/__tests__/entitlements.test.ts`
- Modify: `server/services/profileRepo.ts` (lines 47, 53, 57, 106, 109)
- Modify: `server/auth.ts` (lines 33, 72)
- Modify: `.env.example`

**Interfaces:**
- Consumes: existing `Plan`, `PLANS`, `isPlan`, `entitlementsFor` from `server/lib/entitlements.ts`.
- Produces: `function defaultPlan(): Plan` — reads `process.env.DEFAULT_PLAN` **at call time**, returns `'free'` when unset or invalid.

### Why this is needed

Testers must be able to exercise every feature. The current fallback plan is `free`: 50 executions/day, 20 AI calls/day, 2 active rooms, and `aiCompletions: false` — which would silently hide a whole feature from anyone testing the deployment.

The `'free'` literal is currently repeated at seven sites across two files, including both the Redis and Supabase profile-repo implementations. Consolidating first is what turns this into one environment variable instead of seven chances to miss a spot.

### Why it reads `process.env` at call time

Reading at module load would bake the value in at import, making it untestable without module-cache gymnastics and surprising in any environment that sets variables after startup.

- [ ] **Step 1: Write the failing test**

Create `server/__tests__/entitlements.test.ts`:

```ts
import { describe, it, expect, afterEach } from 'vitest';
import { defaultPlan, entitlementsFor } from '../lib/entitlements';

const ORIGINAL = process.env.DEFAULT_PLAN;

afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.DEFAULT_PLAN;
    else process.env.DEFAULT_PLAN = ORIGINAL;
});

describe('defaultPlan', () => {
    it('falls back to free when DEFAULT_PLAN is unset', () => {
        delete process.env.DEFAULT_PLAN;
        expect(defaultPlan()).toBe('free');
    });

    it('returns pro when DEFAULT_PLAN=pro', () => {
        process.env.DEFAULT_PLAN = 'pro';
        expect(defaultPlan()).toBe('pro');
    });

    it('falls back to free for an unrecognised value rather than throwing', () => {
        process.env.DEFAULT_PLAN = 'enterprise';
        expect(defaultPlan()).toBe('free');
    });

    it('falls back to free for an empty string', () => {
        process.env.DEFAULT_PLAN = '';
        expect(defaultPlan()).toBe('free');
    });

    it('reads the environment at call time, not at import time', () => {
        delete process.env.DEFAULT_PLAN;
        expect(defaultPlan()).toBe('free');
        process.env.DEFAULT_PLAN = 'pro';
        expect(defaultPlan()).toBe('pro');
    });

    it('grants AI completions on the pro default — the feature testers would otherwise not see', () => {
        process.env.DEFAULT_PLAN = 'pro';
        expect(entitlementsFor(defaultPlan()).aiCompletions).toBe(true);
    });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run server/__tests__/entitlements.test.ts`

Expected: FAIL — `defaultPlan` is not exported from `../lib/entitlements`.

- [ ] **Step 3: Implement `defaultPlan()`**

Append to `server/lib/entitlements.ts`:

```ts
/**
 * The plan a user gets when none is recorded on their profile.
 *
 * Reads DEFAULT_PLAN at call time (not import time) so tests and any environment
 * that populates variables after startup behave predictably. An unrecognised
 * value degrades to 'free' rather than throwing — a typo in a hosting dashboard
 * should not take the server down.
 *
 * Set DEFAULT_PLAN=pro on the public test deployment so every tester can reach
 * every feature; 'free' withholds AI completions entirely.
 */
export const defaultPlan = (): Plan => {
    const value = process.env.DEFAULT_PLAN;
    return isPlan(value) ? value : 'free';
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npx vitest run server/__tests__/entitlements.test.ts`

Expected: PASS, 6 tests.

- [ ] **Step 5: Replace the literals in `profileRepo.ts`**

In `server/services/profileRepo.ts`, add `defaultPlan` to the existing import from `../lib/entitlements`, then replace each `'free'` fallback:

Line 47: `plan: isPlan(existing.plan) ? existing.plan : 'free',`
→ `plan: isPlan(existing.plan) ? existing.plan : defaultPlan(),`

Line 53: `plan: isPlan(h.plan) ? h.plan : 'free'`
→ `plan: isPlan(h.plan) ? h.plan : defaultPlan()`

Line 57: `return isPlan(plan) ? plan : 'free';`
→ `return isPlan(plan) ? plan : defaultPlan();`

Line 106: `plan: isPlan(data.plan) ? data.plan : 'free'`
→ `plan: isPlan(data.plan) ? data.plan : defaultPlan()`

Line 109: `return (await this.getProfile(userId))?.plan ?? 'free';`
→ `return (await this.getProfile(userId))?.plan ?? defaultPlan();`

Both the Redis and Supabase implementations must be changed — missing one means the fallback silently depends on which backend is configured.

- [ ] **Step 6: Replace the literals in `auth.ts`**

In `server/auth.ts`, add `defaultPlan` to the existing import from `./lib/entitlements`, then:

Line 33: `let planResolver: (userId: string) => Promise<Plan> = async () => 'free';`
→ `let planResolver: (userId: string) => Promise<Plan> = async () => defaultPlan();`

Line 72: `return 'free' as const;`
→ `return defaultPlan();`

Read the surrounding lines before editing line 72 — if the `as const` is load-bearing for a narrowed return type, `defaultPlan()` already returns `Plan`, so the annotation can simply go. `tsc` in the next step will confirm.

- [ ] **Step 7: Confirm no literals remain**

Run:

```bash
grep -rn "'free'" server/ --include=*.ts | grep -v __tests__ | grep -v entitlements.ts
```

Expected: no output. Any remaining hit is a fallback site that would ignore `DEFAULT_PLAN`.

- [ ] **Step 8: Document the variable**

In `.env.example`, add below the execution-quota comment:

```bash
# Plan assigned to users with no recorded plan. free | pro (default: free).
# Set to `pro` on a shared test deployment so testers can reach every feature —
# `free` caps runs/AI calls and disables AI completions entirely.
DEFAULT_PLAN=
```

- [ ] **Step 9: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: clean typecheck, full suite green.

- [ ] **Step 10: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report test count and the (empty) output of the Step 7 grep.

---

## Task 2: Make the repo deployable

**Files:**
- Modify: `package.json`

**Interfaces:**
- Consumes: nothing.
- Produces: `npm start` — the command Render will run.

### Why `tsx` must move to `dependencies`

The server runs directly from TypeScript via `tsx`; there is no server build step. Render installs with `NODE_ENV=production`, which **prunes `devDependencies`** — so a `start` script calling `tsx` would fail at boot with "tsx: not found" while working perfectly on your machine. This is the single most common way this deployment fails.

`typescript` itself can stay a devDependency: `tsx` uses esbuild and does not invoke `tsc` at runtime.

- [ ] **Step 1: Add the start script**

In `package.json`, add to `scripts`, next to the existing `server` entry:

```json
    "start": "tsx server/index.ts",
```

It deliberately omits `--env-file-if-exists=.env`: on Render the environment comes from the dashboard, and there is no `.env` file.

- [ ] **Step 2: Move `tsx` into `dependencies`**

Remove `"tsx": "^4.21.0"` from `devDependencies` and add it to `dependencies`, keeping alphabetical order among its neighbours.

- [ ] **Step 3: Verify the production install path**

```bash
npm install
npm run build
```

Expected: `npm run build` completes and writes `dist/`. Note the reported bundle size — tldraw is large, and a build over ~10 MB is worth reporting but is not a blocker.

- [ ] **Step 4: Verify the start script boots**

```bash
npm start
```

Expected: logs `Server running on http://localhost:3001`. In another terminal, `curl http://localhost:3001/health` returns `{"ok":true}`. Stop it with Ctrl+C.

- [ ] **Step 5: Stage gate**

Run: `npx tsc --noEmit && npm test`

- [ ] **Step 6: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report the build output size and the `/health` response.

---

## Task 3: Provision the Oracle VM with Redis and Piston

**Files:**
- Create: `docker/oracle/docker-compose.yml`
- Create: `docker/oracle/README.md`

**Interfaces:**
- Consumes: `docker/piston/install-packages.sh` (reused as-is).
- Produces: two endpoints for Task 6's backend configuration —
  - `REDIS_URL=redis://default:<password>@<VM_PUBLIC_IP>:6379`
  - `PISTON_API_URL=http://<VM_PUBLIC_IP>:2000/api/v2`

### Why a VM at all

Piston creates its sandboxes with a **privileged container**, which Render, Railway, and Fly all refuse. It needs a real VM. Redis is co-located because the VM exists anyway, and a self-hosted Redis has no managed free-tier command quota to exhaust — this project previously ran an Upstash free tier dry on presence traffic.

- [ ] **Step 1: Provision the instance**

In Oracle Cloud, create an Always Free **Ampere A1 (ARM)** compute instance running Ubuntu 22.04 or 24.04. Save the SSH private key at creation — it cannot be retrieved later. Note the public IP.

If Ampere capacity is unavailable in your region (common), retry in another availability domain or region. **If you cannot provision a VM at all, stop and report** — the documented fallback is `EXECUTOR=judge0` against managed Judge0, which is a different Task 6 configuration, and that decision is the user's to make.

- [ ] **Step 2: Install Docker on the VM**

SSH in (`ssh -i <key> ubuntu@<VM_PUBLIC_IP>`) and run:

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker ubuntu
```

Log out and back in for the group change to apply. Verify: `docker run --rm hello-world`.

- [ ] **Step 3: Create the compose file**

Create `docker/oracle/docker-compose.yml` in the repo:

```yaml
# Redis + Piston for the public deployment, on a single Oracle Cloud Always Free VM.
#
# Copy this file to the VM and run:
#   REDIS_PASSWORD=<strong-password> docker compose up -d
#   ./install-packages.sh            # once, to install the language runtimes
#
# SECURITY: both ports are open on the host interface because the Render backend
# reaches them over the public internet. They MUST be restricted to Render's
# outbound IPs by BOTH the OCI security list AND the guest firewall (see README).
# Piston has no authentication of its own — an open port 2000 is remote code
# execution on this VM.
services:
  redis:
    image: redis:7.4-alpine
    container_name: codecollab-redis
    restart: always
    command: >
      redis-server
      --appendonly yes
      --requirepass "${REDIS_PASSWORD:?REDIS_PASSWORD is required in production}"
    ports:
      - "6379:6379"
    volumes:
      - redis-data:/data
    logging:
      driver: json-file
      options: { max-size: "50m" }

  piston:
    image: ghcr.io/engineer-man/piston:latest
    container_name: codecollab-piston
    restart: always
    privileged: true
    ports:
      - "2000:2000"
    environment:
      # Always 1 here. The 0 override exists only for local machines behind a
      # TLS-intercepting antivirus, and must never be used on a public host.
      NODE_TLS_REJECT_UNAUTHORIZED: "1"
    volumes:
      - piston-packages:/piston/packages
    tmpfs:
      - /piston/jobs:exec,uid=1000,gid=1000,mode=711
    logging:
      driver: json-file
      options: { max-size: "100m" }

volumes:
  redis-data:
  piston-packages:
```

Unlike `docker/redis/docker-compose.yml`, the password here is **mandatory** — `:?` fails the command rather than silently starting an open Redis on a public IP.

- [ ] **Step 4: Start the stack on the VM**

Copy `docker/oracle/docker-compose.yml` and `docker/piston/install-packages.sh` to the VM, then:

```bash
export REDIS_PASSWORD='<generate a long random password>'
docker compose up -d
chmod +x install-packages.sh && ./install-packages.sh
```

The package install pulls six language runtimes and takes several minutes.

- [ ] **Step 5: Verify locally on the VM**

```bash
curl -s http://localhost:2000/api/v2/runtimes | head -c 400
docker exec codecollab-redis redis-cli -a "$REDIS_PASSWORD" PING
```

Expected: a JSON array containing python, node, typescript, java, gcc, and go; and `PONG`.

- [ ] **Step 6: Lock down the network**

Get Render's outbound IP addresses from the Render dashboard (service → Settings → Outbound IPs) — these are needed before this step can be completed, so if Task 6 has not run yet, deploy the backend first and return here. **Do not leave the ports open in the meantime.**

Two layers, both required — OCI's security list does not filter what the guest firewall allows, and Ubuntu on OCI ships with restrictive `iptables` that will silently block traffic you allowed in the console:

1. **OCI security list** (VCN → Security Lists): add ingress rules for TCP 6379 and TCP 2000 with source restricted to Render's outbound IPs. Leave SSH (22) as-is.
2. **Guest firewall** on the VM, for each Render IP:

```bash
sudo iptables -I INPUT -p tcp --dport 6379 -s <RENDER_IP> -j ACCEPT
sudo iptables -I INPUT -p tcp --dport 2000 -s <RENDER_IP> -j ACCEPT
sudo iptables -A INPUT -p tcp --dport 6379 -j DROP
sudo iptables -A INPUT -p tcp --dport 2000 -j DROP
sudo apt-get install -y iptables-persistent   # answer yes to saving current rules
```

If Render's free tier does not expose static outbound IPs, **stop and report.** The alternative is a Tailscale tunnel between Render and the VM; do not fall back to leaving the ports open to the world.

- [ ] **Step 7: Verify the lockdown from outside**

From your own machine (not the VM, not Render):

```bash
curl --max-time 10 http://<VM_PUBLIC_IP>:2000/api/v2/runtimes
redis-cli -h <VM_PUBLIC_IP> -p 6379 PING
```

Expected: **both time out or are refused.** If either succeeds, the ports are open to the internet — fix before continuing. This is the single most important verification in this plan.

- [ ] **Step 8: Write the VM runbook**

Create `docker/oracle/README.md` capturing: the instance shape and OS, the exact Docker install commands from Step 2, how to start the stack and install packages, both firewall layers with the actual Render IPs used, the external-verification commands from Step 7, and how to restart everything after a VM reboot (`restart: always` handles it, but note the `REDIS_PASSWORD` must be re-exported for any manual `docker compose` command).

- [ ] **Step 9: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report the runtimes list, the `PING` result, and — explicitly — the output of the Step 7 external checks proving both ports are closed.

---

## Task 4: Create the Supabase project

**Files:** none in the repo.

**Interfaces:**
- Consumes: `docker/supabase/schema.sql`.
- Produces: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for Task 6.

- [ ] **Step 1: Create the project**

Create a new free Supabase project. Choose a region near the Render region you will use in Task 6.

- [ ] **Step 2: Apply the schema**

Open the project's SQL editor, paste the full contents of `docker/supabase/schema.sql`, and run it.

- [ ] **Step 3: Verify the tables exist**

In the table editor, confirm all three tables created by `schema.sql` are present:

- `profiles`
- `settings`
- `usage_daily`

If any is missing, the schema did not apply cleanly — re-run it and read the SQL editor's error output rather than continuing.

- [ ] **Step 4: Collect the credentials**

From project settings → API, copy the **project URL** and the **service role** key.

The service role key bypasses row-level security. It is backend-only and must never be given a `VITE_` prefix — every `VITE_` variable is compiled into the public bundle.

- [ ] **Step 5: Verify and report**

Report that the schema applied cleanly and that both values are in hand. **Do not paste the key itself into any report, commit, or file.**

---

## Task 5: Configure Clerk

**Files:** none in the repo.

**Interfaces:**
- Produces: `VITE_CLERK_PUBLISHABLE_KEY` (frontend, build-time) and `CLERK_SECRET_KEY` (backend) for Tasks 6 and 7.

### Which instance to use

Vercel gives you a `*.vercel.app` domain. Clerk **production** instances require a custom domain with DNS records, so this deployment uses Clerk's **development** instance: fully functional sign-in with a development watermark and lower limits. That is acceptable for a testing deployment and becomes a dashboard change, not a code change, when a custom domain is added later.

- [ ] **Step 1: Create the application**

Create a Clerk application. Enable the sign-in methods you want testers to use — email and Google are the low-friction pair.

- [ ] **Step 2: Collect the keys**

From the API keys page, copy the publishable key (`pk_test_…`) and the secret key (`sk_test_…`).

- [ ] **Step 3: Allow the Vercel origin**

After Task 7 gives you the Vercel URL, add it to the Clerk application's allowed origins / domains. Return to this step then — sign-in will fail with a CORS or "invalid host" error until it is done.

- [ ] **Step 4: Verify and report**

Report that both keys are in hand. **Do not paste the secret key anywhere.**

---

## Task 6: Deploy the backend to Render

**Files:** none in the repo (all configuration is in the Render dashboard).

**Interfaces:**
- Consumes: `npm start` (Task 2); `REDIS_URL` and `PISTON_API_URL` (Task 3); Supabase credentials (Task 4); `CLERK_SECRET_KEY` (Task 5).
- Produces: `https://<service>.onrender.com` — the backend origin for Task 7.

- [ ] **Step 1: Create the web service**

Create a Render **Web Service** from the GitHub repository, on the free instance type:

- **Runtime:** Node
- **Build command:** `npm install`
- **Start command:** `npm start`
- **Health check path:** `/health`
- **Auto-deploy:** on, from your default branch
- **Instance count:** 1 — do not enable autoscaling; several call sites assume a single node

There is no server build step; the server runs from TypeScript via `tsx`.

- [ ] **Step 2: Set the environment variables**

In the service's Environment settings:

| Variable | Value |
| --- | --- |
| `DEV_MODE` | `false` |
| `NODE_VERSION` | `20` |
| `ALLOWED_ORIGINS` | *(leave empty for now — set in Task 7 once the Vercel URL exists)* |
| `DEFAULT_PLAN` | `pro` |
| `REDIS_URL` | `redis://default:<password>@<VM_PUBLIC_IP>:6379` |
| `EXECUTOR` | `piston` |
| `PISTON_API_URL` | `http://<VM_PUBLIC_IP>:2000/api/v2` |
| `SUPABASE_URL` | from Task 4 |
| `SUPABASE_SERVICE_ROLE_KEY` | from Task 4 |
| `CLERK_SECRET_KEY` | from Task 5 |
| `OPENROUTER_API_KEY` | your OpenRouter key |
| `AI_MODELS` | `openrouter/free` |
| `AI_COMPLETION_MODEL` | `openrouter/free` |

Do **not** set `PORT` — Render provides it, and the server already reads `process.env.PORT`.
Do **not** set `EXEC_WORKER` — leaving it unset runs execution in-process. Setting it to `true` without also running a worker makes every Run Code hang ~45s and fail.

- [ ] **Step 3: Deploy and read the logs**

Trigger a deploy and watch the log stream. Expected: `Server running on http://localhost:<port>`.

If it fails with `tsx: not found`, Task 2's dependency move did not land. If it hangs at startup, the backend cannot reach Redis on the VM — check the firewall rules from Task 3 Step 6.

- [ ] **Step 4: Verify the backend is up**

```bash
curl https://<service>.onrender.com/health
```

Expected: `{"ok":true}`.

- [ ] **Step 5: Verify it reached the VM**

The service log should show no Redis connection errors. Confirm the connection is real from the VM side:

```bash
docker exec codecollab-redis redis-cli -a "$REDIS_PASSWORD" CLIENT LIST
```

Expected: at least one client connected from a Render IP. An empty list means the backend silently fell back to in-memory state — rooms would then vanish on every restart.

- [ ] **Step 6: Complete the firewall**

Now that the service exists, collect its outbound IPs from Settings → Outbound IPs and finish Task 3 Step 6 if it is still pending. Re-run the Task 3 Step 7 external checks afterwards.

- [ ] **Step 7: Verify and report**

Report the `/health` response, the `CLIENT LIST` evidence, and confirmation that the external port checks still fail from outside.

---

## Task 7: Deploy the frontend to Vercel

**Files:** none in the repo.

**Interfaces:**
- Consumes: the Render backend origin (Task 6); `VITE_CLERK_PUBLISHABLE_KEY` (Task 5).
- Produces: the public URL to share.

### Why no rewrite configuration

The app uses hash routing (`#/room/collab/<id>`), so every path the browser requests is `/`. There is no need for an SPA rewrite rule — and adding one is harmless but pointless.

`VITE_SOCKET_URL` is the single base for both REST (`src/lib/api.ts:6`) and Socket.IO (`src/stores/EventSocketContext.tsx:8`); there is no separate API URL variable.

- [ ] **Step 1: Create the project**

Import the GitHub repository into Vercel:

- **Framework preset:** Vite
- **Build command:** `npm run build`
- **Output directory:** `dist`

- [ ] **Step 2: Set the build-time environment variables**

| Variable | Value |
| --- | --- |
| `VITE_DEV_MODE` | `false` |
| `VITE_SOCKET_URL` | `https://<service>.onrender.com` |
| `VITE_HOCUSPOCUS_URL` | `wss://<service>.onrender.com/collaboration` |
| `VITE_CLERK_PUBLISHABLE_KEY` | `pk_test_…` from Task 5 |

`VITE_HOCUSPOCUS_URL` must use `wss://` (not `ws://`) — a secure page cannot open an insecure WebSocket, and the browser blocks it outright.

These are compiled into the bundle at build time. **Changing any of them requires a redeploy**, not just a restart.

- [ ] **Step 3: Deploy and note the URL**

Deploy, and note the resulting `https://<project>.vercel.app`.

- [ ] **Step 4: Close the loop on CORS and Clerk**

Two settings elsewhere need this URL:

1. **Render:** set `ALLOWED_ORIGINS` to exactly `https://<project>.vercel.app` — no trailing slash, no wildcard. Redeploy the backend.
2. **Clerk:** add the same origin to the application's allowed origins (Task 5 Step 3).

The dev-mode any-localhost CORS bypass (`server/index.ts:33`) is gated on `DEV_MODE`, which is now `false` — so this allowlist is the only thing permitting the frontend to connect. Getting it wrong presents as the page loading fine but never joining a room.

- [ ] **Step 5: Verify the page loads and auth works**

Open the Vercel URL in a fresh incognito window. Sign in with Clerk.

Expected: sign-in completes and the dashboard renders. Check the browser console for CORS errors against the Render origin — those mean Step 4's `ALLOWED_ORIGINS` is wrong.

- [ ] **Step 6: Verify and report**

Report the public URL, and whether sign-in and dashboard load succeeded.

---

## Task 8: Keep the backend warm

**Files:**
- Create: `.github/workflows/keep-warm.yml`

**Interfaces:**
- Consumes: the Render backend URL (Task 6).
- Produces: nothing.

### Why

Render's free tier spins the service down after ~15 minutes idle, with a ~50s cold start. Because the frontend is on Vercel, a visitor arriving during a cold start sees the UI in a connecting state rather than a blank page — but a 50s wait to join a room is still a poor first impression for a tester.

This does not eliminate cold starts; GitHub's scheduled workflows are best-effort and can be delayed under load. It reduces them.

- [ ] **Step 1: Create the workflow**

Create `.github/workflows/keep-warm.yml`:

```yaml
# Pings the Render backend so its free instance does not spin down (~15 min idle,
# ~50s cold start). Best-effort: GitHub delays scheduled runs under load, so this
# reduces cold starts rather than eliminating them.
name: Keep backend warm

on:
  schedule:
    - cron: '*/10 * * * *'
  workflow_dispatch:

jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - name: Ping health endpoint
        run: curl -sSf --max-time 60 "${{ vars.BACKEND_URL }}/health"
```

- [ ] **Step 2: Set the repository variable**

In the GitHub repository settings → Secrets and variables → Actions → Variables, add `BACKEND_URL` = `https://<service>.onrender.com`.

It is a variable rather than a secret because the backend URL is already public in the frontend bundle, and variables are visible in logs, which makes failures easier to diagnose.

- [ ] **Step 3: Verify**

Trigger the workflow manually via `workflow_dispatch` and confirm it succeeds. The first run against a sleeping service may take up to 60s — that is the cold start being absorbed, which is the point.

- [ ] **Step 4: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report the manual run result.

---

## Task 9: Write the deployment runbook

**Files:**
- Create: `DEPLOYING.md`

- [ ] **Step 1: Write it**

Create `DEPLOYING.md` covering:

- **Topology diagram** (text is fine): Vercel → Render → Oracle VM (Redis + Piston), plus Supabase, Clerk, and OpenRouter as external services.
- **Environment variable reference**, one table per environment (Vercel build-time, Render runtime, Oracle VM), with the actual variable names from Tasks 6 and 7 and a note on which are secret.
- **Provisioning order and why**: VM before backend (the backend needs `REDIS_URL` at boot), backend before frontend (the frontend needs the backend URL at build time), and the two circular steps that must be closed afterwards — Render's `ALLOWED_ORIGINS` and the Task 3 firewall, both of which need values that only exist after their dependent is deployed.
- **The security checklist** from Task 10, as a list to re-run after any infrastructure change.
- **Known limitations**, stated plainly: free-tier cold starts; Clerk development instance with its watermark; OpenRouter free models capped at roughly 50 requests/day **shared across all testers** (a one-time $10 credit purchase raises this to ~1000/day); single backend instance with no Socket.IO Redis adapter; and the `EXECUTOR=judge0` fallback if the VM is ever lost.
- **How to rotate a credential** for each of: Redis password, Clerk secret, Supabase service role key, OpenRouter key.

Write what you actually did, with the real values in place (secrets excepted — reference where they live, never their values).

- [ ] **Step 2: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report that the runbook is written.

---

## Task 10: End-to-end verification and security review

**Files:** none — verification only.

This is the gate before sharing the URL with anyone.

- [ ] **Step 1: Security checklist**

Every line must pass. A failure here is a blocker, not a note.

- [ ] `curl https://<service>.onrender.com/health` → `{"ok":true}`
- [ ] From your own machine: `curl --max-time 10 http://<VM_IP>:2000/api/v2/runtimes` → **times out or is refused**
- [ ] From your own machine: `redis-cli -h <VM_IP> -p 6379 PING` → **times out or is refused**
- [ ] Render env: `DEV_MODE=false`
- [ ] Vercel env: `VITE_DEV_MODE=false`
- [ ] Render `ALLOWED_ORIGINS` is exactly the Vercel origin — no wildcard, no trailing slash, no localhost
- [ ] View source / search the deployed JS bundle for `SUPABASE_SERVICE_ROLE`, `sk_test`, and `sk_live` → **no matches.** Any hit means a secret was given a `VITE_` prefix and is now public
- [ ] Redis requires a password: `redis-cli -h <VM_IP> -p 6379 PING` from the VM itself without `-a` → `NOAUTH`
- [ ] Signing out and hitting a room URL directly does not grant access

- [ ] **Step 2: Feature checklist, from a machine that has never seen the app**

- [ ] The Vercel URL loads; Clerk sign-in with Google completes
- [ ] Dashboard renders; creating a **Playground** room works
- [ ] Editing and **Run Code** returns real output — verify **all six languages**: Python, JavaScript, TypeScript, Java, C++, Go
- [ ] Creating a **Collab** room works; the invite link copies
- [ ] A **second person on a different network** joins via the link
- [ ] Code edits propagate live both ways, with remote cursors and name flags
- [ ] **Whiteboard drawings propagate live both ways, with peer cursors** (requires the whiteboard plan)
- [ ] AI chat returns a real, non-mock response
- [ ] AI completions are available — this is the `DEFAULT_PLAN=pro` check; if they are missing, the variable did not take
- [ ] Host controls work: approve a join, kick a participant, end the session
- [ ] Profile and settings changes survive a full page reload
- [ ] Profile changes survive a **backend restart** (redeploy on Render, then reload) — this proves Supabase persistence, not just in-memory state
- [ ] A room with a drawing survives a backend restart
- [ ] Ending a room removes it — the drawing does not come back

- [ ] **Step 3: Cold-start behavior**

Leave the app untouched for 20 minutes with the keep-warm workflow disabled, then load the URL. Confirm the frontend renders and shows a connecting state rather than a blank page or a hard error, then recovers once the backend wakes. Re-enable keep-warm afterwards.

- [ ] **Step 4: Report**

Report every checklist line with pass/fail, quoting the actual command output for each of the three security checks in Step 1 that involve `curl` or `redis-cli`. For any failure, state the symptom rather than a guess at the cause.
