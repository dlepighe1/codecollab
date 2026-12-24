# Plan B: Room Lifecycle & Presence — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rooms snapshot the host's saved settings at creation (palette, notifications, join approval), joiners get host-palette colors by join-order slot with Replit-style named cursors, join approval and join notifications actually drive workspace behavior, and the console runs only files matching the room language via a server-derived `{ roomId, fileId }` execute flow with typed result states.

**Architecture:** Room config (Redis hash `room:<id>:config`) gains `palette`/`notifyOnJoin`/`requireJoinApproval` snapshotted from the host's `ProfileRepo` settings at creation. Join splits into request→admit: pending joiners live in `room:<id>:pending` (TTL), hosts approve/deny over new socket events, `admitToRoom()` is the single admission path and assigns palette slots (`room:<id>:slots`). Colors ride on the participant record and Yjs awareness (`user: { name, color }`); y-codemirror.next renders the cursors, our CSS renders the name flags. `execute-code` becomes `{ roomId, fileId }`: the server resolves content from the live Hocuspocus Y.Doc (same process, `hocuspocus.documents`) with a stored-state fallback, validates the file extension against the room language, and acks a typed `kind` the console renders distinctly.

**Tech Stack:** Socket.IO 4, Hocuspocus 3 + Yjs, y-codemirror.next awareness, zod, existing `Store`/`ProfileRepo`, React 19.

**Spec:** `docs/superpowers/specs/2026-07-04-mvp-rework-design.md` §3, §4, §6 + deferred ledger items 1–7 from Plan A reviews.

**Rules (from spec):**
- **No agent commits** — user commits at Checkpoints.
- **Stage gate after every task:** `npx tsc --noEmit` → `npm test` → (client tasks) `npx vite build` → (socket tasks) `node scripts/room-smoke.mjs` against a running server. Red = root-cause, fix, re-run. Never proceed red.
- Real-tool verification: the smoke script must pass against a live server before the plan closes.

---

## File Map

### Create
```
server/rooms/config.ts                 # snapshotRoomConfig, assignSlot, colorForSlot (pure, TDD)
server/__tests__/roomConfig.test.ts
server/__tests__/languageLock.test.ts  # runnableFile checks (pure)
src/features/workspace/hooks/useJoinApproval.ts   # joiner waiting state + host modal state
src/features/workspace/components/JoinApprovalModal.tsx
src/features/workspace/components/WaitingForHost.tsx
```

### Modify
```
server/auth.ts                         # SocketData declaration merging (ledger 1)
server/rooms.ts                        # snapshot at creation, admitToRoom refactor, approval events, slots, execute-code {roomId,fileId}
server/collab.ts                       # getFileContent(hocuspocus, store, roomId, fileId)
server/index.ts                        # pass hocuspocus into registerRoomHandlers
server/validation.ts                   # execute-code schema change; join-approve/join-deny schemas
server/services/executor.ts            # ExecResult gains phase?: 'compile' | 'run'
server/services/piston.ts              # map compile-stage failures to phase:'compile'
server/services/judge0.ts              # map compile_output to phase:'compile'
src/features/workspace/WorkspaceLayout.tsx   # approval wiring, colors, run gating, console kinds
src/features/workspace/editor/CodeMirrorEditor.tsx  # (no change expected; verify awareness passthrough)
src/index.css                          # .cm-ySelection / .cm-ySelectionInfo name-flag styles
src/features/workspace/participants/ParticipantsPanel.tsx  # participant.color instead of getUserColor
src/features/auth/AuthContext.tsx      # setSessionUser for Clerk hydration (ledger 3)
src/features/auth/ClerkAuthProvider.tsx # ClerkUserSync component (ledger 3)
src/features/settings/tabs/ProfileTab.tsx  # save via PUT /api/profile (ledger 7)
src/features/settings/useServerSettings.ts # saveSeq guard (ledger 4)
src/features/settings/tabs/AppearanceTab.tsx # revert updateProfile on failed save (ledger 5)
src/features/dashboard/useDashboardData.ts  # expose { error } (ledger 6)
src/features/dashboard/Dashboard.tsx        # subtle "stats unavailable" hint (ledger 6)
scripts/room-smoke.mjs                 # colors, approval flow, {roomId,fileId} exec
docs (this plan)                       # amendments as execution discovers drift
```

### Delete
```
src/features/workspace/helpers/colors.ts   # getUserColor — replaced by palette slots
src/features/workspace/components/Whiteboard.tsx  # legacy (spec §9; tldraw is the canvas) — verify zero importers first
```

Server ack contract for `execute-code` (used by Tasks 7, 8, 11):
```typescript
interface ExecAck {
    stdout: string;
    stderr: string;
    exitCode: number;
    kind: 'success' | 'runtime-error' | 'compile-error' | 'rate-limited'
        | 'quota' | 'not-runnable' | 'forbidden' | 'executor-down';
}
```

---

### Task 1: SocketData typing + reconnect note (ledger 1–2)

**Files:**
- Modify: `server/auth.ts`

- [ ] **Step 1:** Add declaration merging near the top of `server/auth.ts` (after imports):
```typescript
declare module 'socket.io' {
    interface SocketData {
        userId: string;
        userName: string;
        plan: Plan;
        connectedAt: number;
    }
}
```

- [ ] **Step 2:** Remove now-redundant casts that the compiler flags as unnecessary (`socket.data.userId as string` in `server/rooms.ts:17-18`, `socket.data.connectedAt as number | undefined` in the disconnect handler — adjust: `connectedAt` is now non-optional in the type; keep the runtime `if (!connectedAt) return;` guard since middleware bypass is theoretically possible). Add a one-line comment in `authenticateSocket`: `// Note: plan is fixed at handshake; the dev plan switcher affects sockets only after reconnect.`

- [ ] **Step 3: Stage gate** — `npx tsc --noEmit && npm test` → green.

### Task 2: Room creation snapshots host settings (TDD)

**Files:**
- Create: `server/rooms/config.ts`, `server/__tests__/roomConfig.test.ts`
- Modify: `server/rooms.ts` (join-room creation branch), `server/index.ts` (no change expected — profileRepo already injected)

- [ ] **Step 1: Failing test** `server/__tests__/roomConfig.test.ts`:
```typescript
import { describe, it, expect } from 'vitest';
import { snapshotRoomConfig, assignSlot, colorForSlot } from '../rooms/config';
import { DEFAULT_SETTINGS } from '../services/profileRepo';

describe('snapshotRoomConfig', () => {
    it('captures palette and behavior flags from host settings', () => {
        const snap = snapshotRoomConfig(DEFAULT_SETTINGS);
        expect(JSON.parse(snap.palette)).toEqual({
            hostColor: DEFAULT_SETTINGS.appearance.myCursorColor,
            participantColors: DEFAULT_SETTINGS.appearance.participantColors,
        });
        expect(snap.notifyOnJoin).toBe('true');
        expect(snap.requireJoinApproval).toBe('false');
    });
});

describe('assignSlot', () => {
    it('assigns 0 for the first participant', () => {
        expect(assignSlot({})).toBe(0);
    });
    it('assigns the lowest free index', () => {
        expect(assignSlot({ a: '0', b: '2' })).toBe(1);
    });
    it('appends when contiguous', () => {
        expect(assignSlot({ a: '0', b: '1' })).toBe(2);
    });
});

describe('colorForSlot', () => {
    const palette = { hostColor: '#3b82f6', participantColors: ['#ef4444', '#10b981'] };
    it('cycles when slots exceed palette length', () => {
        expect(colorForSlot(palette, 0)).toBe('#ef4444');
        expect(colorForSlot(palette, 1)).toBe('#10b981');
        expect(colorForSlot(palette, 2)).toBe('#ef4444'); // 2 % 2
    });
    it('falls back to a default palette when empty', () => {
        expect(colorForSlot({ hostColor: '#000000', participantColors: [] }, 0)).toMatch(/^#[0-9a-f]{6}$/i);
    });
});
```

- [ ] **Step 2: Run** — `npm test -- roomConfig` → FAIL (module not found).

- [ ] **Step 3: Implement** `server/rooms/config.ts`:
```typescript
import type { Settings } from '../services/profileRepo';
import { DEFAULT_SETTINGS } from '../services/profileRepo';

export interface Palette { hostColor: string; participantColors: string[]; }

// Snapshot host settings into room-config hash fields (Redis hashes store strings).
// Behavior is fixed for the room's lifetime even if the host edits settings later (spec §3).
export function snapshotRoomConfig(settings: Settings): { palette: string; notifyOnJoin: string; requireJoinApproval: string } {
    return {
        palette: JSON.stringify({
            hostColor: settings.appearance.myCursorColor,
            participantColors: settings.appearance.participantColors,
        }),
        notifyOnJoin: String(settings.notifications.notifyOnJoin),
        requireJoinApproval: String(settings.privacy.requireJoinApproval),
    };
}

export function parsePalette(raw: string | undefined): Palette {
    try {
        const p = raw ? JSON.parse(raw) : null;
        if (p && typeof p.hostColor === 'string' && Array.isArray(p.participantColors)) return p;
    } catch { /* fall through */ }
    return {
        hostColor: DEFAULT_SETTINGS.appearance.myCursorColor,
        participantColors: DEFAULT_SETTINGS.appearance.participantColors,
    };
}

// Lowest free slot index given existing assignments (hash values are stringified ints).
export function assignSlot(existing: Record<string, string>): number {
    const taken = new Set(Object.values(existing).map(Number));
    let i = 0;
    while (taken.has(i)) i++;
    return i;
}

export function colorForSlot(palette: Palette, slot: number): string {
    const colors = palette.participantColors.length > 0
        ? palette.participantColors
        : DEFAULT_SETTINGS.appearance.participantColors;
    return colors[slot % colors.length];
}
```

- [ ] **Step 4:** Wire into `server/rooms.ts` join-room creation branch (the `if (!roomConfig || Object.keys(roomConfig).length === 0)` block at ~line 93). The creator is the host, so snapshot THEIR settings:
```typescript
import { snapshotRoomConfig, parsePalette, assignSlot, colorForSlot } from './rooms/config';
// in the creation branch:
const hostSettings = await profileRepo.getSettings(userId).catch(() => null);
const behavior = snapshotRoomConfig(hostSettings ?? DEFAULT_SETTINGS);
roomConfig = { language: config?.language || 'javascript', name: config?.name || 'Untitled Room', type: config?.type || 'Collab', created: timestamp, lastActive: timestamp, hostId: userId, ...behavior };
await store.hSet(`room:${roomId}:config`, roomConfig);
```
(Import `DEFAULT_SETTINGS` from `../services/profileRepo` — note `server/rooms.ts` is at the root of server/, and the new module is `server/rooms/config.ts`; verify import paths compile. If `rooms.ts` alongside a `rooms/` directory confuses tsx/module resolution on Windows, name the module `server/lib/roomConfig.ts` instead and adjust all imports in this plan.)

- [ ] **Step 5: Run tests** → PASS. Stage gate: `npx tsc --noEmit && npm test`.

### Task 3: Palette slot assignment + participant color

**Files:**
- Modify: `server/rooms.ts`

- [ ] **Step 1:** In the join-room handler (which after Task 4 becomes `admitToRoom` — do this task first on the current shape), after room config is loaded/created and before the participant record is stored:
```typescript
// Color: host gets palette.hostColor; others get lowest-free-slot palette color (spec §4).
const palette = parsePalette(roomConfig.palette);
let color: string;
if (userId === roomConfig.hostId) {
    color = palette.hostColor;
} else {
    let slotRaw = await store.hGet(`room:${roomId}:slots`, userId);
    if (slotRaw === null) {
        const slots = await store.hGetAll(`room:${roomId}:slots`);
        slotRaw = String(assignSlot(slots));
        await store.hSet(`room:${roomId}:slots`, userId, slotRaw);
    }
    color = colorForSlot(palette, Number(slotRaw));
}
const participant = { ...cosmetic, id: userId, name: cosmetic.name ?? userName, socketId: socket.id, status: 'active', activeTab: 'editor', color };
```
Slot persistence in `room:<id>:slots` makes rejoin stable for the room's lifetime; `delete-room` (host path, ~line 70) must also `await store.del(`room:${roomId}:slots`);`.

- [ ] **Step 2:** Note (comment in code): concurrent joins could race `hGetAll`→`hSet` and share a slot — acceptable for MVP (visual duplication only), Redis `HSETNX` isn't in the Store interface; add `// TODO(plan-e): hSetNx for atomic slot claim` marker.

- [ ] **Step 3: Stage gate** — `npx tsc --noEmit && npm test`. Then live check: start server (`DEV_MODE=true EXECUTOR=mock npm run server`), run `node scripts/room-smoke.mjs` — it must still pass (colors are additive; the exec check needs Piston or asserts per its current tolerance — see Task 11 which updates the script; until then run with Piston up if available, else note the known mock-exec failure).

**Checkpoint:** Tasks 1–3 — suggest commit `feat(server): room config snapshot + palette slot colors`.

### Task 4: Join-approval flow (server)

**Files:**
- Modify: `server/rooms.ts`, `server/validation.ts`

- [ ] **Step 1:** Add schemas to `server/validation.ts`:
```typescript
'join-approve': z.object({ roomId, targetUserId: shortString }),
'join-deny': z.object({ roomId, targetUserId: shortString }),
```

- [ ] **Step 2:** Refactor `server/rooms.ts`: extract the entire current join-room success path (participant record, user:rooms sAdd, config load-or-create, file seed, room-state/room-config/user:joined emits, plus Task 3's color logic) into:
```typescript
const admitToRoom = async (roomId: string, cosmetic: Record<string, unknown>, providedConfig?: { language?: string; name?: string; type?: string }) => { /* moved body */ };
```
The join-room handler becomes:
```typescript
socket.on('join-room', withValidation('join-room', schemas['join-room'], async ({ roomId, user, config }) => {
    try {
        const cosmetic = (user ?? {}) as Record<string, unknown>;
        const existingConfig = await store.hGetAll(`room:${roomId}:config`);
        const roomExists = existingConfig && Object.keys(existingConfig).length > 0;
        const alreadyMember = roomExists ? !!(await store.hGet(`room:${roomId}:users`, userId)) : false;

        if (roomExists && existingConfig.requireJoinApproval === 'true'
            && userId !== existingConfig.hostId && !alreadyMember) {
            // Approval path: park the joiner, ask the host.
            const hostSockets = (await io.in(roomId).fetchSockets()).filter(s => s.data.userId === existingConfig.hostId);
            if (hostSockets.length === 0) {
                socket.emit('join-denied', { roomId, reason: 'The host is not in the room right now — try again later.' });
                return;
            }
            await store.hSet(`room:${roomId}:pending`, userId, JSON.stringify({ name: cosmetic.name ?? userName, socketId: socket.id, requestedAt: Date.now() }));
            await store.expire(`room:${roomId}:pending`, 90); // server-side TTL backstop
            socket.emit('join-pending', { roomId });
            for (const hs of hostSockets) hs.emit('join-request', { roomId, userId, userName: cosmetic.name ?? userName });
            log.info({ roomId }, 'join request pending host approval');
            return;
        }
        socket.join(roomId);
        await admitToRoom(roomId, cosmetic, config);
    } catch (err) {
        log.error({ err, roomId }, 'join-room failed');
        socket.emit('room-state', { files: [], whiteboard: [], participants: [] });
    }
}));
```
IMPORTANT semantics preserved from the current code: `socket.join(roomId)` before `admitToRoom` on the direct path; room creation (config absent) always admits immediately (creator = host).

- [ ] **Step 3:** Approval handlers:
```typescript
socket.on('join-approve', withValidation('join-approve', schemas['join-approve'], async ({ roomId, targetUserId }) => {
    try {
        const config = await store.hGetAll(`room:${roomId}:config`);
        if (!config || config.hostId !== userId) { log.warn({ roomId }, 'non-host approve ignored'); return; }
        const pendingRaw = await store.hGet(`room:${roomId}:pending`, targetUserId);
        if (!pendingRaw) return; // expired or already handled
        const pending = JSON.parse(pendingRaw);
        await store.hDel(`room:${roomId}:pending`, targetUserId);
        const target = io.sockets.sockets.get(pending.socketId);
        if (!target || target.data.userId !== targetUserId) {
            log.warn({ roomId, targetUserId }, 'approved joiner no longer connected');
            return;
        }
        target.join(roomId);
        await admitForSocket(target, roomId, { name: pending.name });
        target.emit('join-approved', { roomId });
    } catch (err) { log.error({ err, roomId }, 'join-approve failed'); }
}));

socket.on('join-deny', withValidation('join-deny', schemas['join-deny'], async ({ roomId, targetUserId }) => {
    try {
        const config = await store.hGetAll(`room:${roomId}:config`);
        if (!config || config.hostId !== userId) return;
        const pendingRaw = await store.hGet(`room:${roomId}:pending`, targetUserId);
        await store.hDel(`room:${roomId}:pending`, targetUserId);
        if (!pendingRaw) return;
        const pending = JSON.parse(pendingRaw);
        io.sockets.sockets.get(pending.socketId)?.emit('join-denied', { roomId, reason: 'The host declined your request to join.' });
    } catch (err) { log.error({ err, roomId }, 'join-deny failed'); }
}));
```
Refactor note: `admitToRoom` closes over `socket` (the joiner). For approval, the ADMITTING socket is the target, not the host's socket — so factor the body as `admitForSocket(s: Socket, roomId, cosmetic, providedConfig?)` taking the socket explicitly (its `userId`/`userName` come from `s.data`), and have the direct path call `admitForSocket(socket, ...)`. All `socket.emit`/`socket.to(roomId)` inside the moved body become `s.emit`/`s.to(roomId)`.

- [ ] **Step 4:** Join notification (spec §3): at the end of `admitForSocket`, after `s.to(roomId).emit('user:joined', participant)`:
```typescript
if (roomConfig.notifyOnJoin === 'true' && s.data.userId !== roomConfig.hostId) {
    const hostSockets = (await io.in(roomId).fetchSockets()).filter(hs => hs.data.userId === roomConfig.hostId);
    for (const hs of hostSockets) hs.emit('join-notification', { roomId, userName: participant.name });
}
```

- [ ] **Step 5: Stage gate** — `npx tsc --noEmit && npm test` (behavioral coverage lands in the Task 11 smoke; keep this gate green).

### Task 5: Join-approval UX (client)

**Files:**
- Create: `src/features/workspace/hooks/useJoinApproval.ts`, `src/features/workspace/components/JoinApprovalModal.tsx`, `src/features/workspace/components/WaitingForHost.tsx`
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

- [ ] **Step 1:** `src/features/workspace/hooks/useJoinApproval.ts`:
```typescript
import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';

export type JoinPhase = 'joining' | 'waiting' | 'admitted' | 'denied';
export interface JoinRequest { userId: string; userName: string; }

// Joiner side: tracks pending/approved/denied. Host side: queues incoming requests.
export function useJoinApproval(socket: Socket | null, roomId: string) {
    const [phase, setPhase] = useState<JoinPhase>('joining');
    const [denyReason, setDenyReason] = useState('');
    const [requests, setRequests] = useState<JoinRequest[]>([]);

    useEffect(() => {
        if (!socket) return;
        const onPending = () => setPhase('waiting');
        const onApproved = () => setPhase('admitted');
        const onDenied = ({ reason }: { reason: string }) => { setDenyReason(reason); setPhase('denied'); };
        const onRequest = (req: JoinRequest & { roomId: string }) => {
            if (req.roomId !== roomId) return;
            setRequests(prev => prev.some(r => r.userId === req.userId) ? prev : [...prev, req]);
        };
        socket.on('join-pending', onPending);
        socket.on('join-approved', onApproved);
        socket.on('join-denied', onDenied);
        socket.on('join-request', onRequest);
        // Joiner-side timeout: intentionally TIGHTER than the server's 90s pending TTL — the
        // UI gives up first; a late approval still flips denied→admitted via join-approved.
        const timer = setTimeout(() => {
            setPhase(p => p === 'waiting' ? 'denied' : p);
            setDenyReason(r => r || 'No response from the host — try again later.');
        }, 60_000);
        return () => {
            socket.off('join-pending', onPending); socket.off('join-approved', onApproved);
            socket.off('join-denied', onDenied); socket.off('join-request', onRequest);
            clearTimeout(timer);
        };
    }, [socket, roomId]);

    const respond = (userId: string, approve: boolean) => {
        socket?.emit(approve ? 'join-approve' : 'join-deny', { roomId, targetUserId: userId });
        setRequests(prev => prev.filter(r => r.userId !== userId));
    };
    const markAdmitted = () => setPhase('admitted');
    return { phase, denyReason, requests, respond, markAdmitted };
}
```

- [ ] **Step 2:** `JoinApprovalModal.tsx` — minimal modal matching the codebase's existing Modal styling (read `src/components/ui/Modal.tsx` and reuse it):
```tsx
import Modal from '../../../components/ui/Modal'; // adapt to the actual export/props (read the file)
import type { JoinRequest } from '../hooks/useJoinApproval';

export function JoinApprovalModal({ request, onRespond }: { request: JoinRequest; onRespond: (userId: string, approve: boolean) => void }) {
    return (
        <Modal isOpen title="Join request" onClose={() => onRespond(request.userId, false)}>
            <p className="text-sm mb-4">Let <span className="font-semibold">{request.userName}</span> into this room?</p>
            <div className="flex gap-2 justify-end">
                <button onClick={() => onRespond(request.userId, false)} className="px-3 py-1.5 rounded-lg text-xs bg-white/10 hover:bg-white/20">Deny</button>
                <button onClick={() => onRespond(request.userId, true)} className="px-3 py-1.5 rounded-lg text-xs bg-emerald-600 hover:bg-emerald-500 text-white">Let them in</button>
            </div>
        </Modal>
    );
}
```
(Adapt Modal props to the real component API after reading it; if it doesn't fit, use the same overlay/panel Tailwind classes the codebase's modals use.)

- [ ] **Step 3:** `WaitingForHost.tsx` — full-pane state shown instead of the workspace while `phase === 'waiting'` (and a denied variant):
```tsx
export function WaitingForHost({ denied, reason }: { denied?: boolean; reason?: string }) {
    return (
        <div className="flex flex-col items-center justify-center h-screen gap-3 text-center">
            {denied ? (
                <>
                    <p className="text-lg font-semibold">You weren't let in</p>
                    <p className="text-sm opacity-70">{reason}</p>
                </>
            ) : (
                <>
                    <div className="animate-spin h-6 w-6 border-2 border-current border-t-transparent rounded-full" />
                    <p className="text-lg font-semibold">Waiting for the host to let you in…</p>
                    <p className="text-sm opacity-70">This times out after a minute.</p>
                </>
            )}
        </div>
    );
}
```

- [ ] **Step 4:** Wire into `WorkspaceLayout.tsx`: instantiate `useJoinApproval(socket, roomId)`; call `markAdmitted()` inside the existing `room-state` handler (receiving room-state = admitted, covers both direct and approved paths); render `WaitingForHost` when phase is `waiting`/`denied` instead of the workspace body; render `JoinApprovalModal` for `requests[0]` when present; add `socket.on('join-notification', ({ userName }) => addToast(`${userName} joined the session`, 'info'))` and REMOVE the unconditional join toast at ~line 217 (`user:joined` → addToast) so join toasts now follow the host's `notifyOnJoin` setting and only the host gets them (spec §3). Non-host participants keep seeing presence via the participants panel.

- [ ] **Step 5:** Gate `collabReady`/Hocuspocus: `useCollaboration(roomId, user?.id, collabReady)` must not connect while waiting (the server would reject a non-member anyway) — verify `collabReady` only becomes true after `room-state` arrives (read the current logic; it already gates on join — keep it correct for the approval path).

- [ ] **Step 6: Stage gate** — `npx tsc --noEmit && npm test && npx vite build`.

**Review round outcomes (post-implementation amendments):**
- The denied branch of `WaitingForHost` includes a "Back to dashboard" button (`useNavigate()` → `navigate('/dashboard')`) so a denied joiner isn't stranded on a dead-end screen.
- `JoinApprovalModal`'s Escape/backdrop dismissal is a no-op (`onClose={() => {}}`) — only the explicit Deny button denies a request; dismissing the modal leaves the request queued.
- `JoinApprovalModal` is keyed by `request.userId` where it's rendered in `WorkspaceLayout.tsx` so a queued second request remounts the modal instead of re-binding buttons in place.
- The host-side `requests` queue additionally tracks `receivedAt` per request and is pruned on a ~10s interval against a 90s TTL matching the server's pending-request TTL, so the host never approves/denies a request the server already silently dropped.

**Checkpoint:** Tasks 4–5 — suggest commit `feat: join approval flow driven by host privacy settings`.

### Task 6: Palette colors everywhere + named cursor flags

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`, `src/features/workspace/participants/ParticipantsPanel.tsx`, `src/index.css`
- Delete: `src/features/workspace/helpers/colors.ts`, `src/features/workspace/components/Whiteboard.tsx`

- [ ] **Step 1:** `grep -rn "getUserColor" src` — replace every usage with the participant's server-assigned `color` (participants arrive in `room-state`/`user:joined` carrying `color` since Task 3). Where a color is needed for the LOCAL user, read it from the local participant record in room-state. Delete `src/features/workspace/helpers/colors.ts` when grep shows zero importers.

- [ ] **Step 2:** Awareness identity: in `WorkspaceLayout.tsx`, after room-state is received AND `provider` exists, set:
```typescript
useEffect(() => {
    if (!provider || !myColor || !user) return;
    provider.awareness?.setLocalStateField('user', { name: user.name, color: myColor, colorLight: myColor + '33' });
}, [provider, myColor, user]);
```
where `myColor` is the local participant's color from room-state (state variable set in the `room-state` handler). y-codemirror.next reads `user.name`/`user.color`/`user.colorLight` for remote selections and the caret label.

- [ ] **Step 3:** Name-flag CSS in `src/index.css` (y-codemirror.next class names):
```css
/* Replit-style remote cursor name flags. Simplification of spec §4's fade-on-idle:
   flags are always visible at reduced opacity, full opacity on hover — pure CSS,
   no mutation observers. */
.cm-ySelectionInfo {
    opacity: 0.85 !important;
    padding: 1px 5px;
    border-radius: 4px 4px 4px 0;
    font-size: 10px;
    font-weight: 600;
    transition: opacity 0.15s ease;
}
.cm-ySelectionCaret:hover .cm-ySelectionInfo { opacity: 1 !important; }
.cm-ySelection { opacity: 0.35; }
```
Verify against the actual DOM y-codemirror.next produces (run two browsers, inspect) — adjust selectors if the library version differs.

- [ ] **Step 4:** Delete `src/features/workspace/components/Whiteboard.tsx` after `grep -rn "components/Whiteboard" src` confirms zero importers (TldrawBoard is the canvas). If an importer exists, report it instead of deleting.

- [ ] **Step 5: Stage gate** — `npx tsc --noEmit && npm test && npx vite build`. Manual check (documented in report): two browser windows, one room — both cursors show name flags in the other window, colors match the host palette order (host blue #3b82f6, first participant #ef4444 with default settings).

### Task 7: Language-locked execution (server)

**Files:**
- Modify: `server/validation.ts`, `server/collab.ts`, `server/rooms.ts`, `server/index.ts`, `server/services/executor.ts`, `server/services/piston.ts`, `server/services/judge0.ts`
- Create: `server/__tests__/languageLock.test.ts`

- [ ] **Step 1: Failing tests** `server/__tests__/languageLock.test.ts` (pure helper):
```typescript
import { describe, it, expect } from 'vitest';
import { runnableFile } from '../rooms/config';

describe('runnableFile', () => {
    it('accepts a file whose extension matches the room language', () => {
        expect(runnableFile('main.py', 'python')).toBe(true);
        expect(runnableFile('main.cpp', 'c++')).toBe(true);   // alias normalization
        expect(runnableFile('main.ts', 'typescript')).toBe(true);
    });
    it('rejects extension mismatches and non-files', () => {
        expect(runnableFile('main.py', 'javascript')).toBe(false);
        expect(runnableFile('README', 'python')).toBe(false);
        expect(runnableFile('notes.md', 'python')).toBe(false);
    });
});
```

- [ ] **Step 2:** Implement in `server/rooms/config.ts`:
```typescript
import { LANGUAGE_TEMPLATES, templateKeyFor } from '../templates';

// Spec §3 rule: the console only runs files whose extension matches the room language.
export function runnableFile(fileName: string, roomLanguage: string): boolean {
    const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
    if (!ext) return false;
    return LANGUAGE_TEMPLATES[templateKeyFor(roomLanguage)].ext === ext;
}
```

- [ ] **Step 3:** `server/collab.ts` — server-side content read (also serves Plan D's AI review):
```typescript
// Read a file's current content: prefer the live in-process Y.Doc (fresher than the
// debounced store write), fall back to the stored update, then to the seed template.
export async function getFileContent(hocuspocus: Hocuspocus, store: Store, roomId: string, fileId: string): Promise<string> {
    const live = hocuspocus.documents.get(roomId);
    if (live) return live.getText(`file:${fileId}`).toString();
    const stored = await store.hGet(`room:${roomId}:state`, 'ydoc');
    const config = await store.hGetAll(`room:${roomId}:config`);
    const doc = new Y.Doc();
    restoreOrSeedDoc(doc, stored, config.language);
    return doc.getText(`file:${fileId}`).toString();
}
```
(Verify `hocuspocus.documents` is the correct accessor for Hocuspocus 3.4 — check `node_modules/@hocuspocus/server/dist` typings; if it's `getDocuments()` or a different shape, adapt and note it.)

- [ ] **Step 4:** `server/validation.ts`: `'execute-code': z.object({ roomId, fileId: nodeId })` (drop `language`/`code` — server derives both).

- [ ] **Step 5:** `server/index.ts`: pass `hocuspocus` into `registerRoomHandlers(io, socket, store, executor, profileRepo, hocuspocus)` (declaration order: `hocuspocus` is created at line ~34, the socket wiring later — verify order allows it).

- [ ] **Step 6:** Rewrite the `execute-code` handler in `server/rooms.ts` (ack shape = `ExecAck` from the File Map):
```typescript
socket.on('execute-code', withValidation('execute-code', schemas['execute-code'], async ({ roomId, fileId }, ack) => {
    const deny = (kind: ExecAck['kind'], msg: string) => ack?.({ stdout: '', stderr: msg, exitCode: 1, kind });
    if (!isMember(roomId)) { deny('forbidden', 'Not a member of this room.'); return; }
    if (!executeLimiter.tryRemove(userId)) { deny('rate-limited', 'Rate limit reached — wait a few seconds and try again.'); return; }
    const limit = entitlementsFor(socket.data.plan).execDailyLimit;
    if (!(await consumeDailyQuota(store, 'exec', userId, limit))) {
        deny('quota', `Daily execution quota reached (${limit}/day for your plan). Resets at midnight UTC.`); return;
    }
    try {
        const config = await store.hGetAll(`room:${roomId}:config`);
        const treeRaw = await store.hGet(`room:${roomId}:state`, 'files');
        const files: TreeNode[] = treeRaw ? JSON.parse(treeRaw) : [];
        const node = findNodeInTree(files, fileId);
        if (!node || node.type !== 'file') { deny('not-runnable', 'File not found in this workspace.'); return; }
        if (!runnableFile(node.name, config.language)) {
            deny('not-runnable', `This is a ${config.language} room — only .${LANGUAGE_TEMPLATES[templateKeyFor(config.language)].ext} files can run.`); return;
        }
        const code = await getFileContent(hocuspocus, store, roomId, fileId);
        const result = await executor.execute({ language: config.language, code });
        ack?.({ ...result, kind: result.exitCode === 0 ? 'success' : (result.phase === 'compile' ? 'compile-error' : 'runtime-error') });
        profileRepo.incrementUsage(userId, { runs: 1 }).catch(err => log.warn({ err }, 'usage runs failed'));
    } catch (err) {
        log.error({ err, roomId, fileId }, 'execute-code failed');
        deny('executor-down', 'Execution engine unreachable — is the Piston container running? (npm run piston:up)');
    }
}));
```
`findNodeInTree`: check `server/helpers/tree.ts` for an existing find; if absent add:
```typescript
export function findNodeInTree(nodes: TreeNode[], id: string): TreeNode | null {
    for (const n of nodes) {
        if (n.id === id) return n;
        if (n.children) { const hit = findNodeInTree(n.children, id); if (hit) return hit; }
    }
    return null;
}
```
Define the `ExecAck` type in `server/rooms/config.ts` and export it.

- [ ] **Step 7:** Executor `phase`: in `server/services/executor.ts` add `phase?: 'compile' | 'run'` to `ExecResult`. In `piston.ts`, when the compile stage exists and has a non-zero code, return its output with `phase: 'compile'` (read the existing stage-mapping code and extend minimally). Same for `judge0.ts` with `compile_output` (status id 6). Mock executor: unchanged (phase undefined).

- [ ] **Step 8: Stage gate** — `npx tsc --noEmit && npm test`. The old smoke's exec call now uses a dead shape — Task 11 updates it; if running smoke now, expect the exec step to be skipped/fail and note it.

### Task 8: Run gating + console states (client)

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

- [ ] **Step 1:** Run gating: `WorkspaceLayout` has `activeFile` (~line 293) and room config. Add:
```typescript
const runnable = !!activeFile && activeFile.type === 'file' && fileMatchesRoomLanguage(activeFile.name, config.runtime);
```
with a small local helper mirroring the server rule (client copy is UX-only; the server enforces):
```typescript
const EXT_BY_LANG: Record<string, string> = { javascript: 'js', typescript: 'ts', python: 'py', java: 'java', cpp: 'cpp', 'c++': 'cpp', go: 'go' };
const fileMatchesRoomLanguage = (name: string, lang: string) =>
    !!name.includes('.') && name.split('.').pop()!.toLowerCase() === (EXT_BY_LANG[lang?.toLowerCase()] ?? '__none__');
```
Both Run buttons (~lines 645, 704): `disabled={isRunning || !runnable}` and `title={runnable ? 'Run' : `This is a ${config.runtime} room — only .${EXT_BY_LANG[config.runtime?.toLowerCase()] ?? '?'} files can run`}`.

- [ ] **Step 2:** Execute flow (~line 311-345): send the new payload and render kinds:
```typescript
const startedAt = Date.now();
appendTerminal({ type: 'system', text: `▶ Running ${targetFile.name}…` });
socket.emit('execute-code', { roomId, fileId: targetFile.id }, (res: ExecAck) => {
    const elapsed = Date.now() - startedAt;
    if (res.stdout) appendTerminal({ type: 'stdout', text: res.stdout });
    if (res.stderr) appendTerminal({ type: 'stderr', text: res.stderr });
    switch (res.kind) {
        case 'success':        appendTerminal({ type: 'system', text: `✓ exited 0 in ${elapsed}ms` }); break;
        case 'runtime-error':  appendTerminal({ type: 'system', text: `✗ exited ${res.exitCode} in ${elapsed}ms` }); break;
        case 'compile-error':  appendTerminal({ type: 'system', text: `✗ compilation failed` }); break;
        case 'quota': case 'rate-limited': case 'not-runnable': case 'forbidden': break; // stderr already explains
        case 'executor-down':  appendTerminal({ type: 'info', text: 'Tip: start the local execution engine with `npm run piston:up`.' }); break;
    }
    setIsRunning(false);
});
```
Adapt to the file's actual terminal-append helper (read how `terminal:output` lines are appended, reuse that path so remote participants still see shared output via the existing `terminal:output` broadcast — keep that behavior: broadcast stdout/stderr lines exactly as the current code does).
Define `ExecAck` client-side in `src/types/index.ts` matching the server shape.

- [ ] **Step 3: Stage gate** — `npx tsc --noEmit && npm test && npx vite build`.

**Checkpoint:** Tasks 6–8 — suggest commit `feat: palette cursors with name flags + language-locked runs with typed console states`.

### Task 9: Clerk→AuthContext hydration + ProfileTab PUT (ledger 3, 7)

**Files:**
- Modify: `src/features/auth/AuthContext.tsx`, `src/features/auth/ClerkAuthProvider.tsx`, `src/features/settings/tabs/ProfileTab.tsx`

- [ ] **Step 1:** `AuthContext.tsx`: export a setter through context — add `setSessionUser: (u: User | null) => void` to `AuthContextType`, implemented as a thin wrapper over `setUser` that ALSO skips localStorage persistence for Clerk-derived users (persist only dev users; Clerk is the source of truth on reload). Read the file's existing persistence effect and gate it: persist to `codecollab_auth` only when `user.id.startsWith('dev-')`.

- [ ] **Step 2:** `ClerkAuthProvider.tsx`: add a `ClerkUserSync` sibling to `TokenBridge`:
```tsx
import { useUser } from '@clerk/clerk-react';
import { useAuth } from './hooks/useAuth';
import { apiFetch } from '../../lib/api';

const ClerkUserSync = () => {
    const { user: clerkUser, isLoaded } = useUser();
    const { setSessionUser } = useAuth();
    useEffect(() => {
        if (!isLoaded) return;
        if (!clerkUser) { setSessionUser(null); return; }
        let cancelled = false;
        (async () => {
            let plan = 'free', displayName = clerkUser.fullName || clerkUser.username || 'User';
            try {
                const { profile } = await apiFetch<{ profile: { plan: string; displayName: string } }>('/api/profile');
                plan = profile.plan; if (profile.displayName) displayName = profile.displayName;
            } catch { /* offline: free-tier defaults */ }
            if (cancelled) return;
            setSessionUser({
                id: clerkUser.id, name: displayName,
                username: clerkUser.username || clerkUser.id,
                email: clerkUser.primaryEmailAddress?.emailAddress || '',
                avatar: clerkUser.imageUrl,
                tier: plan === 'pro' ? 'Pro' : 'Free',
            } as User);
        })();
        return () => { cancelled = true; };
    }, [isLoaded, clerkUser, setSessionUser]);
    return null;
};
```
Mount `<ClerkUserSync />` next to `<TokenBridge />`. CRITICAL ORDERING: `ClerkAuthProvider` currently wraps `AuthProvider` or vice versa — read `src/App.tsx`/`main.tsx`; `ClerkUserSync` needs BOTH Clerk context and Auth context, so it must render inside both. If `ClerkAuthProvider` is outside `AuthProvider`, mount `ClerkUserSync` from inside `AuthProvider`'s children instead (e.g., a component rendered in `App.tsx` under both providers). Adapt `User` fields to the real type in `src/types/index.ts` (fill required fields with sensible defaults; do NOT invent usage/billing data — leave optional fields undefined so live dashboard data comes from `/api/usage`).

- [ ] **Step 3:** `ProfileTab.tsx`: on save, additionally `await apiFetch('/api/profile', { method: 'PUT', body: JSON.stringify({ displayName, avatar }) })` (only include defined fields; surface failure with the tab's existing feedback pattern or a small inline banner like AppearanceTab's).

- [ ] **Step 4: Stage gate** — `npx tsc --noEmit && npm test && npx vite build`. Note in report: full Clerk-session verification requires real Clerk keys (user-run); code path must at least be exercised by build/typecheck and a dev-mode regression pass (dev login still works, dashboard still renders).

### Task 10: Settings robustness + dashboard error hint (ledger 4–6)

**Files:**
- Modify: `src/features/settings/useServerSettings.ts`, `src/features/settings/tabs/AppearanceTab.tsx`, `src/features/dashboard/useDashboardData.ts`, `src/features/dashboard/Dashboard.tsx`

- [ ] **Step 1 (ledger 4):** `useServerSettings.ts` — overlapping-save guard:
```typescript
const saveSeq = useRef(0);
// in save():
const mySeq = ++saveSeq.current;
// ...on failure:
if (mySeq === saveSeq.current) setSettings(lastGood.current); // only the LATEST failed save reverts, and to lastGood, not the pre-save snapshot
```

- [ ] **Step 2 (ledger 5):** `AppearanceTab.tsx` — in `handleAppThemeSelect`, capture the previous `dashboardTheme` before `updateProfile`; if the server save returns false, call `updateProfile({ dashboardTheme: previous })` so local and server state don't diverge.

- [ ] **Step 3 (ledger 6):** `useDashboardData.ts` — return `{ ...stats, error: boolean }` (true when the live fetch threw); `Dashboard.tsx` — when `error && live`, render a subtle inline hint near the stats (`<span className="text-xs opacity-60">stats unavailable right now</span>`) so zeros aren't mistaken for data loss. Keep mocks/dev unchanged.

- [ ] **Step 4: Stage gate** — `npx tsc --noEmit && npm test && npx vite build`.

### Task 11: Smoke extensions + full plan gate

**Files:**
- Modify: `scripts/room-smoke.mjs`

- [ ] **Step 1:** Read the current script fully, then extend (keep its two-client structure and conventions):
1. **Colors:** after alice (creator/host) and bob join a default-settings room: assert alice's participant record has `color === '#3b82f6'` (host default) and bob's has `color === '#ef4444'` (slot 0). Both from `room-state`/`user:joined` payloads.
2. **Exec:** replace the `{ roomId, language, code }` emit with `{ roomId, fileId: 'main' }`; assert ack `kind` is `'success'` and stdout contains `Hello CodeCollab!` (the template — content comes from the seeded doc) when a real executor is up; when `EXECUTOR=mock`, assert `kind === 'success'` and stdout contains `[Mock]` instead (detect via the ack text; make the assertion tolerant of both real and mock so the smoke is green in both environments).
3. **Not-runnable:** create `notes.md` via `file:create`, execute it, assert `kind === 'not-runnable'`.
4. **Approval flow:** third client carol: first PUT host settings `privacy.requireJoinApproval = true` via `/api/settings` with alice's dev headers, create a NEW room (fresh roomId) as alice, then carol emits join-room → expect `join-pending`; alice receives `join-request` → emits `join-approve` → carol receives `join-approved` and then `room-state`. Then a deny case with a fourth id: `join-deny` → `join-denied`.
5. **Join notification:** with default settings (notifyOnJoin true), assert alice receives `join-notification` when bob joins.

- [ ] **Step 2: Full plan gate, run for real:**
```
npx tsc --noEmit
npm test
npx vite build
# terminal 1: DEV_MODE=true npm run server        (EXECUTOR per .env; mock also acceptable)
# terminal 2:
npm run smoke:profile
node scripts/room-smoke.mjs
```
All green. If Docker + Piston are available, run once with `EXECUTOR=piston` for the real-execution assertion; otherwise note mock-mode coverage in the report.

- [ ] **Step 3:** Manual two-browser checklist (document results in the checkpoint report): named colored cursors both directions; approval modal flow; join toast obeys settings; Run disabled on a `.md` file with tooltip; console shows ✓/✗ states.

**Checkpoint (end of Plan B):** suggest commit `feat: room lifecycle, palette presence, and language-locked console (Plan B)`.

---

## Self-review notes (done at write time)

- Spec §3 → Tasks 2, 4, 5, 7 (snapshot, approval, notification, language lock server); §4 → Tasks 3, 6 (slots, awareness flags); §6 → Tasks 7, 8 (typed kinds, console rendering). Ledger 1–7 → Tasks 1, 9, 10. Smoke/real-tool mandate → Task 11.
- Type consistency: `ExecAck`, `Palette`, `snapshotRoomConfig`/`parsePalette`/`assignSlot`/`colorForSlot`/`runnableFile` all defined in `server/rooms/config.ts` and imported consistently in Tasks 3, 4, 7, 8 (client copies only the ext map, deliberately).
- Known simplifications called out in-plan: CSS-only cursor-flag fade (no idle detection), slot-assignment race documented as MVP-acceptable, client ext map duplicated for UX with server as enforcement.
- Deviation risk flagged inline: `server/rooms.ts` + new `server/rooms/` directory module resolution on Windows (Task 2 Step 4 fallback name), Hocuspocus `documents` accessor (Task 7 Step 3 verify note), Modal component API (Task 5 Step 2 adapt note).
