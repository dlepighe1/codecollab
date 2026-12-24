# Public Deployment + Whiteboard Real-Time Sync — Design

**Date:** 2026-08-05
**Status:** Approved, ready for planning

---

## Goal

Two independent pieces of work with one shared outcome — a URL you can hand to
other people so they can exercise every feature of CodeCollab:

1. **Part 1 — Whiteboard sync.** Make tldraw drawings propagate between
   participants in real time. Today they do not propagate at all.
2. **Part 2 — Public deployment.** Get the app onto free hosting with real Clerk
   auth, working code execution, AI, and profile persistence.

The two parts share no code. They yield **two separate implementation plans**.
Part 1 should land first so the deployed build has a working canvas.

---

# Part 1 — Whiteboard Real-Time Sync

## Problem

`src/features/workspace/whiteboard/TldrawBoard.tsx` renders a bare `<Tldraw>`
component backed by tldraw's default in-memory local store. There is no Yjs
binding and no socket wiring, so a drawing exists only in the browser that drew
it.

This is not a regression. The Phase 4 plan
(`docs/superpowers/plans/2026-03-26-phase4-codemirror-tldraw-hocuspocus.md`,
Task 4) states it outright:

> tldraw Yjs whiteboard sync requires `@tldraw/sync` (not currently installed).
> Whiteboard collaboration is deferred to Phase 5. For now, tldraw operates as a
> standalone local whiteboard.

Phase 5 shipped workers and polish instead. The legacy Socket.IO-based
`Whiteboard.tsx` that *did* broadcast was deleted in the MVP rework as dead code.
So whiteboard collaboration has never existed in this codebase.

## Approach

Bind tldraw's store to the **Y.Doc the room already has**, rather than adopting
`@tldraw/sync`.

**Why not `@tldraw/sync`:** it is the official path, but it requires running a
tldraw sync server (`@tldraw/sync-core`, designed for Cloudflare Durable
Objects) as a second WebSocket endpoint with its own authentication and its own
persistence layer. The room already has an authenticated, Redis-persisted Yjs
document served by Hocuspocus. A Yjs binding reuses all three — auth,
persistence, and room lifecycle — and adds no new runtime dependency (`yjs` is
already installed).

**Why not Socket.IO snapshot broadcast** (what the deleted `Whiteboard.tsx`
did): no conflict resolution, no persistence, and last-write-wins clobbering
whenever two people draw at once.

## Architecture

### Data location

Whiteboard records live in `ydoc.getMap<TLRecord>('tldraw')`, keyed by record
id, inside the same Y.Doc that holds the code. The editor uses `file:*`
`Y.Text`s, so there is no key collision, and `getFileContent`
(`server/collab.ts`) reads only `file:`-prefixed keys — it is unaffected.

### Components

**`src/features/workspace/whiteboard/tldrawYjsBinding.ts`** — pure, testable
binding logic. No React, no tldraw React components.

- `applyLocalChanges(ymap, changes, origin)` — translate a tldraw
  `HistoryEntry` into Y.Map writes.
- `applyRemoteChanges(store, events)` — translate Y.Map events into tldraw
  `put`/`remove` calls.
- `hydrate(store, ymap)` — initial two-way reconciliation.

**`src/features/workspace/whiteboard/useTldrawSync.ts`** — React hook that wires
the binding to a live editor, subscribes/unsubscribes, and manages presence.

**`TldrawBoard.tsx`** — gains `ydoc`, `awareness`, and `user` props, and renders
the sync component inside `<Tldraw>` (alongside the existing `SetDarkMode`) so
it can reach the editor via `useEditor()`.

**`WorkspaceLayout.tsx:832`** — passes `ydoc`, `provider?.awareness`, and `user`
down. All three already exist in that scope (`WorkspaceLayout.tsx:127`).

### Sync loop

**Local → remote.** `editor.store.listen(handler, { source: 'user', scope: 'document' })`.
Writes go through `ydoc.transact(fn, LOCAL_ORIGIN)` so the observer can identify
and skip its own echoes.

- `source: 'user'` excludes changes we applied from the network (which arrive as
  `source: 'remote'`), preventing an infinite loop.
- `scope: 'document'` excludes `session` and `presence` scoped records. This
  matters: `session` scope holds the camera position, and syncing it would drag
  every participant's viewport to follow whoever panned last.

Both filter values are confirmed present in the installed
`@tldraw/store@4.5.3` (`StoreListenerFilters`).

**Remote → local.** `ymap.observeDeep((events, transaction) => ...)`, returning
early when `transaction.origin === LOCAL_ORIGIN`. Surviving changes are applied
inside `editor.store.mergeRemoteChanges(fn)`, which tags them `source: 'remote'`
so the local listener ignores them and they stay out of the local undo stack.

### Hydration order — the critical correctness detail

A client mounting the board must **wait for the provider to finish its initial
sync** before deciding whether the shared map is empty. Without that gate, the
second participant's blank canvas is treated as authoritative and seeds an empty
state over everyone else's drawing.

Sequence:

1. Wait for `provider.synced` (or the `synced` event; already-synced providers
   expose the flag as `true` immediately).
2. If `ymap.size > 0` — remote wins. `store.mergeRemoteChanges(() => store.put([...ymap.values()]))`.
3. If `ymap.size === 0` — this client is first. Seed the map from the store's
   current document records.
4. Only then attach both listeners.

### Presence and cursors

Live canvas cursors reuse the awareness channel the editor already populates
with `{ name, color }` (`WorkspaceLayout.tsx:332`), so canvas cursors carry the
same host-assigned colors as the code editor's carets — no second color scheme.

- Local: `createPresenceStateDerivation($user)(store)`, published to
  `awareness.setLocalStateField('tldraw-presence', ...)`.
- Remote: awareness `change` events → `InstancePresenceRecordType` records →
  `store.mergeRemoteChanges(() => store.put([...]))`; removed clients get their
  presence record deleted.

`createPresenceStateDerivation` and `InstancePresenceRecordType` are both
confirmed exported by the installed `@tldraw/tlschema@4.5.3`.

### Persistence

**Requirement: a drawing persists as long as the room is alive, and no longer.**

This is satisfied by construction, with zero new server code. Hocuspocus's
existing `onStoreDocument` (`server/collab.ts:61`) encodes the whole Y.Doc to
base64 into the `ydoc` field of the `room:<id>:state` hash on a 2s debounce.
That key carries **no TTL** — it survives backend restarts and periods with
nobody connected, and is destroyed only when the host ends the room, where
`delete-room` (`server/rooms.ts:84`) deletes `room:<id>:state` outright.

So whiteboard content shares the room's exact lifetime: same storage key, same
creation, same deletion. There is no separate whiteboard retention policy to
implement or keep in sync.

### Cleanup: remove the orphaned legacy whiteboard handlers

`server/rooms.ts` still carries two live Socket.IO handlers from the deleted
legacy `Whiteboard.tsx`:

- `whiteboard:draw` (line 408) — persists elements to a **second, competing**
  field (`'whiteboard'`) on the same `room:<id>:state` hash.
- `cursor:move-whiteboard` (line 422) — broadcasts canvas cursors, now
  superseded by Yjs awareness presence.

Nothing under `src/` emits or listens to either; they are server-only orphans.
Both handlers and their schemas (`server/validation.ts` lines 48 and 50) are
removed as part of this work. Leaving them would mean two storage locations for
whiteboard state and two cursor channels, only one of which is real.

### Playground rooms

`useCollaboration` returns a `provider` of `null` when Hocuspocus is not
configured or the room is solo. The hook no-ops in that case and tldraw behaves
exactly as it does today — local, functional, unsynced.

### Unmount behavior

The board is conditionally rendered (`activeTab !== 'editor'`), so it unmounts
whenever the user switches to the code editor. This is safe: the Y.Map is the
source of truth and lives on the Y.Doc, which outlives the component. Changes
made by others while the board is unmounted are captured by Yjs and re-hydrated
on remount.

## Scope: drawn content only

The requirement is freehand drawing — pencil, shapes, arrows, text — not image
or file embedding. Image and file drops are therefore **out of scope and
actively blocked**, by overriding tldraw's external content handler for `files`.

Blocking rather than merely not-supporting is deliberate. tldraw inlines pasted
images as data URLs in the document, and `onStoreDocument` re-serializes the
**entire** Y.Doc to Redis every 2 seconds — one pasted screenshot would turn
every subsequent save into a multi-megabyte write and degrade sync for everyone
in the room. Supporting assets properly needs out-of-band blob storage.

All of tldraw's drawing tools work normally; only file/image ingestion is
disabled. Vector content is small, so the whole-doc-per-save persistence model
is comfortable for drawn shapes.

## Testing

**Unit** (`src/features/workspace/whiteboard/__tests__/tldrawYjsBinding.test.ts`) —
the binding functions against two real `Y.Doc`s relaying updates to each other,
with a minimal fake store. Full tldraw in jsdom is too heavy to be worth it.

- A shape created on doc A appears on doc B.
- A shape deleted on A is removed from B.
- Concurrent creation of *different* shapes on A and B converges to both.
- Concurrent edits to the *same* shape converge without throwing.
- Late joiner with an empty local store does not clear a populated map.
- Applying a remote change does not re-emit it as a local change (no echo).

**Manual** — two browser profiles in one collab room:

- Draw in each; both directions render live.
- Cursors appear with the correct names and host-assigned colors.
- Switching to the editor tab and back preserves the drawing.
- A page reload restores the drawing.
- **Room-lifetime persistence:** restart the backend with nobody connected, then
  rejoin — the drawing is still there.
- **Room-lifetime cleanup:** the host ends the room; the Redis key is gone
  (`docker exec codecollab-redis redis-cli HGETALL room:<id>:state` returns
  empty), and the drawing does not reappear in a new room with the same name.
- Dropping an image onto the canvas is rejected and does not corrupt the board.

**Stage gate** — `npx tsc --noEmit` and `npm test` must pass before the part is
considered done.

---

# Part 2 — Public Deployment

## Target topology

| Piece | Host | Notes |
| --- | --- | --- |
| Frontend (`dist/`) | **Vercel** | Static. App uses hash routing, so no SPA rewrite config is needed. |
| Backend (Express + Socket.IO + Hocuspocus) | **Render**, free web service | Long-lived process, WebSockets supported. |
| Redis | **Oracle Cloud Always Free VM** | Same box as Piston. No managed free-tier command quota to exhaust. |
| Executor (Piston) | **Same Oracle VM** | Needs a privileged container; PaaS hosts will not allow it. |
| Profiles/settings | **Supabase**, new free project | Apply `docker/supabase/schema.sql`. |
| AI | **OpenRouter** free key | — |
| Auth | **Clerk** free tier, development instance | — |

Running Redis and Piston on the same VM is deliberate: the VM is required for
Piston regardless, and co-locating Redis avoids a managed provider's command
quota (a previous Upstash free tier was exhausted by presence traffic on this
project).

## Known constraints

These are accepted for a testing deployment, not defects to fix now.

**Render free tier spins down after ~15 minutes idle**, with a ~50s cold start.
Mitigated by an external cron (cron-job.org or a GitHub Actions schedule) hitting
`/health` every 10 minutes. The Vercel frontend is unaffected, so a visitor
arriving during a cold start sees the UI in a connecting state rather than a
blank page.

**Clerk production instances require a custom domain.** On `*.vercel.app` the
deployment uses Clerk **development** keys: fully functional sign-in, with a
development watermark and lower limits. Moving to a custom domain later is a
Clerk dashboard change plus DNS records, not a code change.

**OpenRouter free models cap at ~50 requests/day across the whole key**, shared
by every tester — not per user. A one-time $10 credit purchase raises this to
1000/day. Until then the app-level AI quota will never be the binding limit.

**Piston needs a privileged container.** If the Oracle Cloud VM cannot be
provisioned (their signup is card-gated and frequently rejects), the fallback is
`EXECUTOR=judge0` pointed at managed Judge0 CE on RapidAPI's free tier (50
runs/day, zero infrastructure). Because execution sits behind the `CodeExecutor`
interface selected by env var at boot, this fallback is a configuration change,
not a code change.

**Single backend instance only.** Several call sites still assume one node
(`io.sockets.sockets.get`). Scaling past one instance would require a Socket.IO
Redis adapter. Out of scope.

## Code changes required

Small and contained:

1. **`start` script** in `package.json` for Render's start command
   (`tsx server/index.ts` — the server runs from TypeScript, no build step).
2. **`DEFAULT_PLAN` env var.** Set to `pro` in production so every tester gets
   the full entitlement set. The current default is `free`: 50 executions/day,
   20 AI calls/day, 2 active rooms, and **no AI completions** — which would
   silently hide a feature from testers.

   The `'free'` fallback is currently a string literal repeated at eight sites
   (`server/services/profileRepo.ts` lines 47, 53, 57, 106, 109 — both the Redis
   and Supabase repo implementations — and `server/auth.ts` lines 33 and 72).
   Add a single `defaultPlan()` helper to `server/lib/entitlements.ts` that
   reads and validates `process.env.DEFAULT_PLAN`, defaulting to `'free'`, and
   replace every literal with it. Consolidating first is what makes this one
   env var rather than eight chances to miss a spot.
3. **`docker/oracle/docker-compose.yml`** — Redis + Piston for the VM, with
   Redis bound to the private interface and a password set.
4. **`DEPLOYING.md`** — the runbook: VM provisioning, firewall rules, Vercel and
   Render setup, Clerk configuration, environment variables for each of the
   three environments, and the smoke-test checklist.
5. **`.env.example`** — document the new `DEFAULT_PLAN` variable.

## Security checklist before sharing the URL

- `DEV_MODE=false` **and** `VITE_DEV_MODE=false`. With dev mode on, anyone can
  claim any identity by typing an email.
- `ALLOWED_ORIGINS` set to the exact Vercel origin. The permissive
  any-localhost CORS rule (`server/index.ts:33`) is gated on dev mode and will
  correctly stop applying.
- Oracle VM firewall (both the OCI security list **and** the guest `iptables`)
  restricted so ports 2000 (Piston) and 6379 (Redis) accept traffic only from
  Render's egress. Piston has no authentication of its own — an open port 2000
  is arbitrary remote code execution.
- Redis `requirepass` set, `REDIS_URL` carrying the credential.
- Supabase service role key set only on the backend, never as a `VITE_` variable.

## Verification

Deployment is done when, from a machine that has never seen the app:

1. The Vercel URL loads and Clerk sign-in completes with a Google account.
2. Creating a collab room works, and a second person on a different network
   joins via the invite link.
3. Code edits propagate live between the two, with cursors and name flags.
4. **Whiteboard drawings propagate live between the two** (requires Part 1).
5. Run Code returns real output for all six languages.
6. AI chat returns a real (non-mock) response.
7. Profile/settings changes survive a full page reload and a backend restart.
8. `curl https://<backend>/health` returns `{"ok":true}`.
