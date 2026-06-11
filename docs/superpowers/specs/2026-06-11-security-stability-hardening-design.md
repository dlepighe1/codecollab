# Phase 1: Security & Stability Hardening — Design

Date: 2026-06-11
Status: Approved
Roadmap: see `2026-06-11-roadmap.md`

## Goal

Make the realtime server trustworthy: every connection is authenticated, every privileged
action is authorized, file content has exactly one sync mechanism, the Redis layer actually
connects, and failures are visible. This is the foundation the Judge0, AI, and UI phases
build on.

## Non-goals

- Judge0 / Docker (Phase 2) — the existing server-side Piston service remains the executor for now.
- OpenRouter AI (Phase 3) — the Gemini `define` leak is *fixed* in Phase 3 when AI moves server-side; revoke the exposed key immediately regardless.
- Any visual changes (Phases 4–5).

## Design

### 1. Socket.IO authentication (Clerk)

**Server** (`server/index.ts` + new `server/auth.ts`):
- Add `@clerk/backend`. An `io.use()` middleware reads `socket.handshake.auth.token` and
  verifies it networklessly (`verifyToken` with `CLERK_SECRET_KEY`). On success it sets
  `socket.data.userId` / `socket.data.userName` from the verified claims and the connection
  proceeds; on failure the connection is rejected.
- **Dev bypass:** when `DEV_MODE=true` (server env, mirroring `VITE_DEV_MODE`), the middleware
  instead accepts `socket.handshake.auth.devUser` `{ id, name }` where `id` must start with
  `dev-`. In production (`DEV_MODE` unset) a Clerk token is mandatory.
- Every event handler uses `socket.data.userId` as the identity. Client-supplied `userId`
  fields in payloads are no longer trusted anywhere (`get-user-rooms`, `delete-room`,
  `pause-room`, `user:status-change`, `user:presence-update`, `join-room`'s `user.id`).
  The existing `handshake.query.userId` usage in `disconnecting` switches to `socket.data.userId`.

**Client** (`src/stores/EventSocketContext.tsx`):
- When Clerk is configured, obtain the session token via Clerk's `getToken()` (exposed through
  the auth layer in `src/features/auth/`) and pass it as `auth: { token }` in the `io()` options;
  Socket.IO re-sends `auth` on reconnect, and the context refreshes the token before reconnect attempts.
- In dev mode, pass `auth: { devUser: { id, name } }` from the existing local-storage dev user.
- Replace the hardcoded `const SOCKET_URL = 'http://localhost:3001'` with
  `import.meta.env.VITE_SOCKET_URL ?? 'http://localhost:3001'`.

### 2. Authorization rules (server)

- `delete-room`: if verified user is the room's `hostId` → delete room keys and broadcast
  `session-ended`; otherwise → remove only the caller's own membership.
- `kick-user`: allowed only when verified user equals `config.hostId`; otherwise ignored and logged.
- `join-room`: the participant record's `id` comes from `socket.data.userId`; cosmetic fields
  (name, avatar, preferences) may come from the payload.
- Mutating room events (`file:*`, `whiteboard:draw`, `terminal:output`, `execute-code`) require
  the caller to be a member of `room:{roomId}:users`; non-members are ignored and logged.

### 3. Hocuspocus authentication

- **Client** (`src/features/workspace/collaboration/useCollaboration.ts`): pass the same Clerk
  token (or `dev:{id}` token in dev mode) via `HocuspocusProvider`'s `token` option.
- **Server**: add `onAuthenticate` to the `Hocuspocus` instance — verify the token (same logic
  as the socket middleware) and confirm the user is present in `room:{documentName}:users`
  (document name == roomId). Reject otherwise.
- **Ordering:** the provider must connect only after `join-room` has registered the user.
  `useCollaboration` gains a `ready` gate: `WorkspaceLayout` creates the provider after the
  `room-state` event confirms membership.
- Remove the now-pointless `HOCUSPOCUS_SECRET` env var (Clerk verification replaces it).

### 4. Redis client fix

- Replace the `redis` (node-redis TCP) dynamic import with the `@upstash/redis` REST client
  (already a dependency), which the existing `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`
  values are for and which works from Render's free tier.
- New `server/services/redis.ts` exports a single `Store` interface with the methods the server
  uses (`exists`, `hSet`, `hGet`, `hGetAll`, `hDel`, `hLen`, `del`, `sAdd`, `sMembers`, `sRem`)
  and two implementations: `UpstashStore` (adapter over `@upstash/redis`) and the existing
  `InMemoryStore` (local dev fallback, unchanged behavior).

### 5. Sync consolidation — Yjs owns file content

- **Single source of truth:** file content lives only in the room's Y.Doc
  (`ydoc.getText('file:{fileId}')`, as the editor already does via `yCollab`).
- **Delete the racy path:** remove the `file:update` socket event on server and client, and stop
  storing `content` inside the file-tree JSON in `room:{roomId}:state.files`. The tree keeps
  metadata only (id, name, type, language, children).
- **Persistence:** Hocuspocus `onStoreDocument` (debounce ~2s, maxDebounce ~10s) writes the
  encoded Y.Doc update (base64) to `room:{roomId}:ydoc`; `onLoadDocument` restores it. Content
  now survives server restarts — which the in-memory Hocuspocus previously lost while the
  socket path "restored" stale copies (the root of the clobbering).
- **Seeding:** when a room is created, the server seeds the language template into the Y.Doc
  (via Hocuspocus `onLoadDocument` when no stored state exists) instead of into the tree JSON.
- **Tree ops stay on Socket.IO** (`file:create/rename/delete/move`) — they mutate metadata only,
  so the read-modify-write race on content disappears. `file:delete` also clears the
  corresponding Y.Text from the doc.

### 6. Remove the client-side execution path

- Delete `src/lib/piston.ts` and `src/lib/workers/piston.worker.ts`.
- `WorkspaceLayout`'s run action reads the active file's content from the Y.Doc
  (`getYText(fileId).toString()`) and emits `execute-code` over the authenticated socket;
  the existing server handler (`server/services/piston.ts`, unchanged this phase) executes and
  the result is rendered in the terminal and broadcast to the room.
- Add a per-user token-bucket rate limit on `execute-code` (e.g. 5 runs/min) in the server —
  the enforcement point Phase 2's quotas plug into.
- Remove `VITE_PISTON_API_URL` from `.env` (server keeps its own `PISTON_API_URL` until Phase 2).

### 7. CORS, validation, logging

- **CORS:** `ALLOWED_ORIGINS` env (comma-separated; default `http://localhost:3000`) applied to
  both Express `cors()` and the Socket.IO server.
- **Validation:** zod schemas for every socket event payload in `server/validation.ts`, applied
  via a `withValidation(schema, handler)` wrapper that logs and drops invalid payloads.
- **Logging:** `pino` logger (`server/lib/logger.ts`). Every empty `catch {}` becomes a logged
  error; handlers stay non-throwing. Connection lifecycle logged at info, payload rejections at warn.

## Error handling

- Auth middleware failures reject the connection with a `connect_error` the client surfaces
  ("session expired — refresh"). The client refreshes the Clerk token and retries once.
- If Upstash is unreachable at startup, the server logs the error and falls back to
  `InMemoryStore` (current behavior, now visible in logs).
- Invalid payloads never crash a handler; they are logged with event name + socket user.

## Testing

- Add `vitest` for the server: unit tests for zod schemas, the authorization rules (extracted as
  pure functions taking `(userId, roomConfig)`), and `InMemoryStore`/`UpstashStore` behavioral
  parity (Upstash mocked).
- Integration smoke test with `socket.io-client`: unauthenticated connection rejected; non-host
  `kick-user` ignored; host `delete-room` works.
- Manual two-browser checklist: concurrent edits in the same file converge; content survives
  server restart; non-host cannot delete the host's room.

## Acceptance criteria

1. A socket connection without a valid Clerk token (or dev user when `DEV_MODE=true`) is rejected.
2. A Hocuspocus connection without a valid token for a room the user has joined is rejected.
3. Non-host `delete-room` / `kick-user` attempts have no effect on other users.
4. With Upstash env vars set, room state is actually written to Upstash (verifiable in console).
5. `file:update` no longer exists; two users typing in different files simultaneously lose nothing.
6. The browser makes no request to `emkc.org`; runs go through the socket and are rate-limited.
7. Server logs are structured (pino) and no empty catch blocks remain in `server/`.
