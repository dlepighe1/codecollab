import type { Server, Socket } from 'socket.io';
import type { Hocuspocus } from '@hocuspocus/server';
import type { Store } from './services/redis';
import type { TreeNode } from './helpers/tree';
import { schemas, withValidation } from './validation';
import { addNodeToTree, countNodes, deleteNodeFromTree, moveNodeInTree, updateNodeInTree, findNode } from './helpers/tree';
import { templateKeyFor, LANGUAGE_TEMPLATES } from './templates';
import { createRateLimiter, TokenBucket, type RateLimiter } from './lib/rateLimit';
import { createLock, type Lock } from './lib/locks';
import { logger } from './lib/logger';
import { consumeDailyQuota } from './lib/quota';
import { entitlementsFor } from './lib/entitlements';
import { ExecBusyError, type ExecQueue } from './services/execQueue';
import type { ProfileRepo } from './services/profileRepo';
import { DEFAULT_SETTINGS } from './services/profileRepo';
import { snapshotRoomConfig, parsePalette, assignSlot, colorForSlot, runnableFile, roomIsFull, ABSENT_SEAT_MS, MAX_ROOM_MEMBERS, MAX_ROOM_NODES, type ExecAck } from './rooms/config';
import { getFileContent, markRoomEnded, tombstoneRoom, revokeCollabConnections } from './collab';
import { RedisStore } from './services/redis';
import { recordActiveMinute } from './lib/activity';

// Rooms are kept alive by use. Without a TTL every room ever created stays in Redis
// forever, so memory only ever grows and an eviction policy eventually starts
// dropping *random* live keys. Every write path refreshes the window.
const ROOM_TTL_SECONDS = Number(process.env.ROOM_TTL_SECONDS ?? 30 * 24 * 60 * 60);

// A joiner connected to ANOTHER instance is reachable through the adapter, but what
// comes back is a RemoteSocket, not a Socket: same emit/join/leave/data, no `.to()`.
// Admission is written against this shared surface so it works either way.
interface AdmittableSocket {
    id: string;
    data: Socket['data'];
    emit(event: string, ...args: unknown[]): unknown;
    join(room: string): void | Promise<void>;
    leave(room: string): void | Promise<void>;
}

// Built once per store, not per socket. The lock and the limiter are the two pieces
// that MUST be shared across instances: a per-process mutex lets two nodes admit a
// fifth member into a four-person room, and a per-process bucket gives a user N x
// the advertised run limit when N instances are running.
let coordination: { store: Store; lock: Lock; executeLimiter: RateLimiter; treeLimiter: RateLimiter } | null = null;
function coordinationFor(store: Store) {
    if (!coordination || coordination.store !== store) {
        coordination = {
            store,
            lock: createLock(store),
            executeLimiter: createRateLimiter(store, 'exec', 5, 5 / 60), // 5 runs burst, refills at 5/min per user
            treeLimiter: createRateLimiter(store, 'tree', 40, 2), // file and folder changes per user
        };
    }
    return coordination;
}

// Look a socket up by id ANYWHERE on the cluster. io.sockets.sockets is this
// process's map only, so on a second instance an approved joiner connected to
// another node simply looked "no longer connected" and was silently dropped.
// fetchSockets() goes through the adapter and returns a RemoteSocket for them.
async function findSocket(io: Server, socketId: string): Promise<AdmittableSocket | undefined> {
    const local = io.sockets.sockets.get(socketId);
    if (local) return local as unknown as AdmittableSocket;
    const [remote] = await io.in(socketId).fetchSockets();
    return remote as unknown as AdmittableSocket | undefined;
}

function revokeEverywhere(io: Server, store: Store, hocuspocus: Hocuspocus, roomId: string, memberId?: string) {
    revokeCollabConnections(hocuspocus, roomId, memberId);
    if (store instanceof RedisStore) io.serverSideEmit('collab:revoke', roomId, memberId);
}

/** Closes a room for everyone and erases it. Callers check who may do this. */
export async function endRoom(io: Server, store: Store, hocuspocus: Hocuspocus, roomId: string, reason: string): Promise<void> {
    // Tell anyone still waiting for approval that the room is gone.
    const pendingMap = await store.hGetAll(`room:${roomId}:pending`);
    for (const raw of Object.values(pendingMap)) {
        try {
            const pending = JSON.parse(raw);
            (await findSocket(io, pending.socketId))?.emit('join-denied', { roomId, reason });
        } catch { /* corrupted entry — nothing to notify */ }
    }
    const roomUsers = await store.hGetAll(`room:${roomId}:users`);
    for (const memberId of Object.keys(roomUsers)) {
        await store.sRem(`user:${memberId}:rooms`, roomId);
    }
    // Tombstone first, THEN close and unload. unloadDocument() refuses to
    // run while a debounced store is still pending, so closing connections
    // alone does not guarantee the document is gone -- a store queued
    // before the delete would otherwise land afterwards and leave an orphan
    // room:<id>:state behind. The tombstone makes that late write a no-op.
    markRoomEnded(roomId);
    await tombstoneRoom(store, roomId);
    hocuspocus.closeConnections(roomId);
    const liveDocument = hocuspocus.documents.get(roomId);
    if (liveDocument) await hocuspocus.unloadDocument(liveDocument).catch((err) => logger.warn({ err, roomId }, 'failed to unload room document'));
    for (const suffix of ['pending', 'config', 'state', 'users', 'slots', 'removed']) await store.del(`room:${roomId}:${suffix}`);
    revokeEverywhere(io, store, hocuspocus, roomId);
    io.to(roomId).emit('session-ended');
    // Otherwise they still count as members, and a late event could recreate the room.
    io.in(roomId).socketsLeave(roomId);
}

/** Takes someone out of every room, ending the ones they host. For account deletion. */
export async function removeUserFromRooms(io: Server, store: Store, hocuspocus: Hocuspocus, userId: string): Promise<void> {
    const { lock } = coordinationFor(store);
    // First, so nothing they send can recreate a membership.
    for (const s of await io.fetchSockets()) if (s.data.userId === userId) s.disconnect(true);
    for (const roomId of await store.sMembers(`user:${userId}:rooms`)) {
        if (await store.hGet(`room:${roomId}:config`, 'hostId') === userId) {
            await endRoom(io, store, hocuspocus, roomId, 'This room was closed.');
            continue;
        }
        // Same lock as admission and disconnect cleanup, which rewrite the membership.
        await lock.runExclusive(`room-admission:${roomId}`, async () => {
            await store.hDel(`room:${roomId}:users`, userId);
            await store.hDel(`room:${roomId}:slots`, userId);
        });
        revokeEverywhere(io, store, hocuspocus, roomId, userId);
        io.to(roomId).emit('user:left', { userId, userName: '' });
    }
    await store.del(`user:${userId}:rooms`);
}

export function registerRoomHandlers(io: Server, socket: Socket, store: Store, execQueue: ExecQueue, profileRepo: ProfileRepo, hocuspocus: Hocuspocus) {
    const userId = socket.data.userId;
    const userName = socket.data.userName;
    const log = logger.child({ userId, socketId: socket.id });
    const { lock, executeLimiter, treeLimiter } = coordinationFor(store);

    // Membership = joined via join-room (socket.join). In-memory, no Redis hit per event.
    const isMember = (roomId: string) => socket.rooms.has(roomId);
    const revoke = (roomId: string, memberId?: string) => revokeEverywhere(io, store, hocuspocus, roomId, memberId);

    // Redis keeps a hash's TTL across field writes, so refreshing on every touch is
    // what actually keeps an active room alive. `pending` is excluded: it has its own
    // 90s approval window and must not inherit the room lifetime.
    const refreshRoomTtl = async (roomId: string) => {
        if (!(ROOM_TTL_SECONDS > 0)) return;
        await Promise.all(['config', 'state', 'users', 'slots', 'removed'].map((suffix) =>
            store.expire(`room:${roomId}:${suffix}`, ROOM_TTL_SECONDS).catch((err) => {
                log.warn({ err, roomId, suffix }, 'room ttl refresh failed');
                return 0;
            })));
    };

    const touchRoom = async (roomId: string) => {
        try {
            await store.hSet(`room:${roomId}:config`, 'lastActive', Date.now().toString());
            await refreshRoomTtl(roomId);
        }
        catch (err) { log.error({ err, roomId }, 'failed to touch room'); }
    };

    // At most twice a second, so a flood of refusals cannot be turned into a flood of replies.
    const TOO_FAST = 'Too many changes at once. Wait a moment and try again.';
    let resyncTimer: ReturnType<typeof setTimeout> | undefined;
    const resyncTree = (roomId: string, reason: string) => {
        resyncTimer ??= setTimeout(() => {
            resyncTimer = undefined;
            if (!isMember(roomId)) return;
            store.hGet(`room:${roomId}:state`, 'files')
                .then((raw) => { socket.emit('file:rejected', { files: raw ? JSON.parse(raw) : [], reason }); })
                .catch((err) => log.warn({ err, roomId }, 'file tree resync failed'));
        }, 500);
    };

    // Per-connection ceiling on every event. Far above what the app sends; what gets
    // through still meets the specific limits above.
    const events = new TokenBucket(200, 50);
    let floodLogged = false;
    socket.use(([event, payload], next) => {
        if (events.tryRemove('')) return next();
        if (!floodLogged) { floodLogged = true; log.warn({ event }, 'socket event flood: dropping events'); }
        if (String(event).startsWith('file:') && typeof payload?.roomId === 'string') resyncTree(payload.roomId, TOO_FAST);
    });

    // Someone is present while any of their sockets is in the room, on any instance.
    const present = async (roomId: string): Promise<Set<string>> =>
        new Set((await io.in(roomId).fetchSockets()).map((s) => s.data.userId as string));

    // Called once this socket has left. Under the admission lock and checked against live
    // sockets, so it cannot overwrite a rejoin or another tab that is still open.
    const markAbsent = (roomId: string) => lock.runExclusive(`room-admission:${roomId}`, async () => {
        const raw = await store.hGet(`room:${roomId}:users`, userId);
        if (!raw || (await present(roomId)).has(userId)) return;
        await store.hSet(`room:${roomId}:users`, userId, JSON.stringify({ ...JSON.parse(raw), status: 'paused', pausedAt: Date.now() }));
        io.to(roomId).emit('user:paused', { userId });
    });

    // Whether `memberId` can have a seat. Membership outlives the connection so people can
    // come back, but once the room is full a newcomer may take the seat of whoever has
    // been gone longest. Call under the admission lock; `take` performs the swap.
    const seatAvailable = async (roomId: string, hostId: string, memberId: string, take: boolean): Promise<boolean> => {
        const users = await store.hGetAll(`room:${roomId}:users`);
        if (memberId === hostId || !roomIsFull(Object.keys(users).length, memberId in users)) return true;
        const here = await present(roomId);
        const gone: { id: string; name: string; pausedAt: number }[] = [];
        for (const [id, raw] of Object.entries(users)) {
            if (id === hostId || here.has(id)) continue;
            const user = JSON.parse(raw);
            if (typeof user.pausedAt !== 'number') {
                // Their instance crashed before recording the exit: start the clock now.
                user.pausedAt = Date.now();
                await store.hSet(`room:${roomId}:users`, id, JSON.stringify({ ...user, status: 'paused' }));
            }
            if (Date.now() - user.pausedAt >= ABSENT_SEAT_MS) gone.push({ id, name: user.name, pausedAt: user.pausedAt });
        }
        const [longest] = gone.sort((a, b) => a.pausedAt - b.pausedAt);
        if (!longest) return false;
        if (take) {
            await store.hDel(`room:${roomId}:users`, longest.id);
            await store.hDel(`room:${roomId}:slots`, longest.id);
            revoke(roomId, longest.id);
            io.to(roomId).emit('user:left', { userId: longest.id, userName: longest.name });
            log.info({ roomId, releasedUserId: longest.id }, 'absent member\'s seat released');
        }
        return true;
    };
    const mayJoin = (roomId: string, hostId: string, memberId: string) =>
        lock.runExclusive(`room-admission:${roomId}`, () => seatAvailable(roomId, hostId, memberId, false));

    // Read-modify-write of the whole tree. The lock has to be cluster-wide: with a
    // process-local mutex two instances can both read the same tree, both apply their
    // own mutation, and the second write silently discards the first one's file.
    // `mutate` returns a reason to refuse the change. The sender has already applied it
    // on their own screen, so a refusal also sends them the real tree.
    const withTree = async (roomId: string, mutate: (files: TreeNode[]) => string | void): Promise<boolean> => {
        try {
            if (!(await treeLimiter.take(userId))) { resyncTree(roomId, TOO_FAST); return false; }
            const refusal = await lock.runExclusive(`room-tree:${roomId}`, async () => {
                const str = await store.hGet(`room:${roomId}:state`, 'files');
                const files: TreeNode[] = str ? JSON.parse(str) : [];
                const reason = mutate(files);
                if (reason) return reason;
                await store.hSet(`room:${roomId}:state`, 'files', JSON.stringify(files));
                await touchRoom(roomId);
            });
            if (refusal) { resyncTree(roomId, refusal); return false; }
            return true;
        } catch (err) {
            log.error({ err, roomId }, 'tree mutation failed');
            return false;
        }
    };

    // Rooms this person hosts. Visiting other people's rooms does not use the allowance.
    const activeRoomCount = async (memberId: string): Promise<number> => {
        const roomIds = await store.sMembers(`user:${memberId}:rooms`);
        let active = 0;
        for (const id of roomIds) {
            const config = await store.hGetAll(`room:${id}:config`);
            if (config.hostId === memberId) active += 1;
            else if (!config.hostId) await store.sRem(`user:${memberId}:rooms`, id);
        }
        return active;
    };

    socket.on('check-room', withValidation('check-room', schemas['check-room'], async ({ roomId }, ack) => {
        try { ack?.((await store.exists(`room:${roomId}:config`)) === 1); }
        catch (err) { log.error({ err, roomId }, 'check-room failed'); ack?.(false); }
    }));

    socket.on('get-user-rooms', async () => {
        try {
            const roomIds = await store.sMembers(`user:${userId}:rooms`);
            const rooms = [];
            for (const rId of roomIds) {
                const config = await store.hGetAll(`room:${rId}:config`);
                const usersCount = await store.hLen(`room:${rId}:users`);
                if (config && Object.keys(config).length > 0) {
                    rooms.push({ id: rId, name: config.name, type: config.type, language: config.language, lastActive: config.lastActive || config.created, participants: usersCount || 0, hostId: config.hostId });
                } else {
                    await store.sRem(`user:${userId}:rooms`, rId);
                }
            }
            rooms.sort((a, b) => Number(b.lastActive) - Number(a.lastActive));
            socket.emit('user-rooms-list', rooms);
        } catch (err) {
            log.error({ err }, 'get-user-rooms failed');
            socket.emit('user-rooms-list', []);
        }
    });

    socket.on('delete-room', withValidation('delete-room', schemas['delete-room'], async ({ roomId }) => {
        try {
            await store.sRem(`user:${userId}:rooms`, roomId);
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (config && config.hostId === userId) {
                await endRoom(io, store, hocuspocus, roomId, 'This room was closed by the host.');
                log.info({ roomId }, 'host deleted room');
            } else {
                await store.hDel(`room:${roomId}:users`, userId);
                revoke(roomId, userId);
                io.to(roomId).emit('user:left', { userId, userName });
            }
        } catch (err) { log.error({ err, roomId }, 'delete-room failed'); }
    }));

    const socketById = (socketId: string) => findSocket(io, socketId);

    // Single admission path, shared by the direct join and the host-approved join.
    // Takes the ADMITTING socket explicitly: for a direct join that's the joiner's own
    // socket, for an approved join it's the joiner's socket looked up by the HOST's
    // socket (different from the socket handling the join-approve event).
    const admitForSocket = async (
        s: AdmittableSocket,
        roomId: string,
        cosmetic: Record<string, unknown>,
        providedConfig?: { language?: string; name?: string; type?: string }
    ): Promise<boolean> => lock.runExclusive(`room-admission:${roomId}`, async () => {
        const sUserId = s.data.userId;
        const sUserName = s.data.userName;

        let roomConfig = await store.hGetAll(`room:${roomId}:config`);
        const timestamp = Date.now().toString();
        // hostId — not "hash is non-empty" — is the marker of an initialized room.
        // touchRoom() writes `lastActive` with hSet, which CREATES the config hash on a
        // room that was never joined. A pause-room/tree write landing before the first
        // join-room therefore left a hash holding only lastActive; the old emptiness check
        // then took the "existing room" branch and never seeded language/hostId/palette,
        // so the room stayed unrunnable forever ("this room isn't fully initialized yet").
        if (!roomConfig.hostId) {
            // The creator is the host: snapshot THEIR saved settings into the room
            // config (spec §3) — behavior stays fixed for the room's lifetime even
            // if the host edits settings later.
            const hostSettings = await profileRepo.getSettings(sUserId).catch(() => null);
            const behavior = snapshotRoomConfig(hostSettings ?? DEFAULT_SETTINGS);
            roomConfig = { language: providedConfig?.language || 'javascript', name: providedConfig?.name || 'Untitled Room', type: providedConfig?.type || 'Collab', created: timestamp, lastActive: timestamp, hostId: sUserId, ...behavior };
            const roomLimit = entitlementsFor(s.data.plan).maxActiveRooms;
            // The plan's active-room cap spans rooms, so the per-room lock above does
            // not protect it: creating two rooms at once would count the same "before"
            // state twice. A second lock keyed on the USER closes that. Nesting is safe
            // -- nothing else takes user-rooms, so there is no cycle to deadlock on.
            const withinLimit = await lock.runExclusive(`user-rooms:${sUserId}`, async () => {
                if (await activeRoomCount(sUserId) >= roomLimit) return false;
                // Create the room inside the same critical section, so the next
                // concurrent creation counts this one.
                await store.hSet(`room:${roomId}:config`, roomConfig);
                await store.sAdd(`user:${sUserId}:rooms`, roomId);
                return true;
            });
            if (!withinLimit) {
                s.emit('join-denied', { roomId, reason: `Your plan allows ${roomLimit} active room${roomLimit === 1 ? '' : 's'}. End an existing room before creating another.` });
                log.info({ roomId, roomLimit }, 'room creation rejected: active-room limit');
                return false;
            }
        } else {
            // Checked again under the lock: the kick may have landed after join-room looked.
            if (sUserId !== roomConfig.hostId && await store.hGet(`room:${roomId}:removed`, sUserId)) {
                s.emit('join-denied', { roomId, reason: 'The host removed you from this room.' });
                return false;
            }
            if (!(await seatAvailable(roomId, roomConfig.hostId, sUserId, true))) {
                s.emit('join-denied', { roomId, reason: `This room is full. It is limited to ${MAX_ROOM_MEMBERS} people.` });
                return false;
            }
            await store.hSet(`room:${roomId}:config`, 'lastActive', timestamp);
            roomConfig.lastActive = timestamp;
        }

        // Color: host gets palette.hostColor; others get lowest-free-slot palette color (spec §4).
        const palette = parsePalette(roomConfig.palette);
        let color: string;
        if (sUserId === roomConfig.hostId) {
            color = palette.hostColor;
        } else {
            let slotRaw = await store.hGet(`room:${roomId}:slots`, sUserId);
            if (slotRaw === null) {
                const slots = await store.hGetAll(`room:${roomId}:slots`);
                slotRaw = String(assignSlot(slots));
                await store.hSet(`room:${roomId}:slots`, sUserId, slotRaw);
            }
            // Guard corrupted slot values (e.g. a stray non-numeric hash field).
            color = colorForSlot(palette, Number(slotRaw) || 0);
        }

        const participant = { ...cosmetic, id: sUserId, name: cosmetic.name ?? sUserName, socketId: s.id, status: 'active', activeTab: 'editor', color };
        await store.hSet(`room:${roomId}:users`, sUserId, JSON.stringify(participant));
        await store.sAdd(`user:${sUserId}:rooms`, roomId);

        const roomState = await store.hGetAll(`room:${roomId}:state`);
        let files: TreeNode[] = [];
        let whiteboard: unknown[] = [];
        if (roomState.files) { try { files = JSON.parse(roomState.files); } catch { files = []; } }
        if (!files || files.length === 0) {
            // Metadata only — content is seeded into the Y.Doc by the collab server.
            const langKey = templateKeyFor(roomConfig.language);
            files = [{ id: 'main', name: `main.${LANGUAGE_TEMPLATES[langKey].ext}`, type: 'file', language: langKey }];
            await store.hSet(`room:${roomId}:state`, 'files', JSON.stringify(files));
        }
        if (roomState.whiteboard) { try { whiteboard = JSON.parse(roomState.whiteboard); } catch { whiteboard = []; } }

        const usersMap = await store.hGetAll(`room:${roomId}:users`);
        const participants = Object.values(usersMap).map((u) => JSON.parse(u));
        s.emit('room-state', { files, whiteboard, participants });
        s.emit('room-config', roomConfig);
        // io.to(...).except(id) rather than s.to(...): it goes through the adapter, so
        // it reaches members on other instances, and it works when `s` is a RemoteSocket.
        io.to(roomId).except(s.id).emit('user:joined', participant);
        await refreshRoomTtl(roomId);
        log.info({ roomId }, 'user joined room');

        // Join notification (spec §3): tell the host, unless the host is the one joining.
        if (roomConfig.notifyOnJoin === 'true' && sUserId !== roomConfig.hostId) {
            const hostSockets = (await io.in(roomId).fetchSockets()).filter((hs) => hs.data.userId === roomConfig.hostId);
            for (const hs of hostSockets) hs.emit('join-notification', { roomId, userName: participant.name });
        }
        return true;
    });

    socket.on('join-room', withValidation('join-room', schemas['join-room'], async ({ roomId, user, config }) => {
        try {
            // Identity is server-verified; payload user supplies cosmetic fields only.
            const cosmetic = (user ?? {}) as Record<string, unknown>;

            const existingConfig = await store.hGetAll(`room:${roomId}:config`);
            const roomExists = existingConfig && Object.keys(existingConfig).length > 0;
            // Someone the host removed needs the host's approval to return, whatever the
            // room's own approval setting.
            const removed = roomExists ? !!(await store.hGet(`room:${roomId}:removed`, userId)) : false;
            const alreadyMember = roomExists && !removed ? !!(await store.hGet(`room:${roomId}:users`, userId)) : false;

            // Hard cap: a room holds at most MAX_ROOM_MEMBERS (host + 3). Turn away a
            // NEW joiner once the room is full; existing members and the host still get
            // in. Checked before the approval branch so a full room is refused outright
            // (no point parking a request the host couldn't accept). Reuses the
            // join-denied channel the client already renders as a full-pane message.
            if (existingConfig.hostId && !alreadyMember && !(await mayJoin(roomId, existingConfig.hostId, userId))) {
                socket.emit('join-denied', { roomId, reason: `This room is full — it's limited to ${MAX_ROOM_MEMBERS} people.` });
                log.info({ roomId, userId }, 'join rejected: room full');
                return;
            }

            if (roomExists && (removed || existingConfig.requireJoinApproval === 'true')
                && userId !== existingConfig.hostId && !alreadyMember) {
                // Approval path: park the joiner, ask the host.
                const hostSockets = (await io.in(roomId).fetchSockets()).filter((s) => s.data.userId === existingConfig.hostId);
                if (hostSockets.length === 0) {
                    socket.emit('join-denied', { roomId, reason: 'The host is not in the room right now — try again later.' });
                    return;
                }
                // Dedupe/spam guard: a repeat join-room from the same socket only
                // re-acks the joiner — hosts are not re-notified. A different
                // socketId is a legit reconnect: overwrite and notify hosts once.
                const existingPendingRaw = await store.hGet(`room:${roomId}:pending`, userId);
                if (existingPendingRaw) {
                    try {
                        const existingPending = JSON.parse(existingPendingRaw);
                        if (existingPending.socketId === socket.id) {
                            socket.emit('join-pending', { roomId });
                            return;
                        }
                    } catch { /* corrupted entry — fall through and overwrite */ }
                }
                await store.hSet(`room:${roomId}:pending`, userId, JSON.stringify({ cosmetic, socketId: socket.id, requestedAt: Date.now() }));
                await store.expire(`room:${roomId}:pending`, 90); // server-side TTL backstop
                socket.emit('join-pending', { roomId });
                for (const hs of hostSockets) hs.emit('join-request', { roomId, userId, userName: cosmetic.name ?? userName });
                log.info({ roomId }, 'join request pending host approval');
                return;
            }
            socket.join(roomId);
            if (!(await admitForSocket(socket, roomId, cosmetic, config))) socket.leave(roomId);
        } catch (err) {
            log.error({ err, roomId }, 'join-room failed');
            socket.emit('join-denied', { roomId, reason: 'The room could not be joined. Please retry when the service recovers.' });
        }
    }));

    socket.on('join-approve', withValidation('join-approve', schemas['join-approve'], async ({ roomId, targetUserId }) => {
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (!config || config.hostId !== userId) { log.warn({ roomId }, 'non-host approve ignored'); return; }
            const pendingRaw = await store.hGet(`room:${roomId}:pending`, targetUserId);
            if (!pendingRaw) return; // expired or already handled
            const pending = JSON.parse(pendingRaw);
            // Per-entry staleness check: the whole-hash TTL refresh can keep
            // entries alive past the joiner's client-side timeout.
            if (Date.now() - pending.requestedAt > 90_000) {
                await store.hDel(`room:${roomId}:pending`, targetUserId);
                return;
            }
            // Atomic claim: hDel returns 0 if another host action already took it.
            if ((await store.hDel(`room:${roomId}:pending`, targetUserId)) === 0) return; // lost the race to another host action
            const target = await socketById(pending.socketId);
            if (!target || target.data.userId !== targetUserId) {
                log.warn({ roomId, targetUserId }, 'approved joiner no longer connected');
                return;
            }
            // Re-check the cap at admission: the room may have filled between the
            // request and the host's approval (e.g. two pending joiners approved in a
            // row, or a direct joiner slipped in). Don't admit a 5th person.
            if (!(await mayJoin(roomId, config.hostId, targetUserId))) {
                target.emit('join-denied', { roomId, reason: `This room is full — it's limited to ${MAX_ROOM_MEMBERS} people.` });
                log.info({ roomId, targetUserId }, 'approved join rejected: room full at admission');
                return;
            }
            await store.hDel(`room:${roomId}:removed`, targetUserId); // approval undoes a kick
            await target.join(roomId);
            if (!(await admitForSocket(target, roomId, pending.cosmetic ?? {}))) {
                target.leave(roomId);
                return;
            }
            target.emit('join-approved', { roomId });
        } catch (err) { log.error({ err, roomId }, 'join-approve failed'); }
    }));

    socket.on('join-deny', withValidation('join-deny', schemas['join-deny'], async ({ roomId, targetUserId }) => {
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (!config || config.hostId !== userId) return;
            const pendingRaw = await store.hGet(`room:${roomId}:pending`, targetUserId);
            if (!pendingRaw) return;
            // Atomic claim: hDel returns 0 if another host action already took it.
            if ((await store.hDel(`room:${roomId}:pending`, targetUserId)) === 0) return; // lost the race to another host action
            const pending = JSON.parse(pendingRaw);
            (await socketById(pending.socketId))?.emit('join-denied', { roomId, reason: 'The host declined your request to join.' });
        } catch (err) { log.error({ err, roomId }, 'join-deny failed'); }
    }));

    const updateUserField = async (roomId: string, field: 'activeTab' | 'status', value: string) => {
        if (!isMember(roomId)) return;
        try {
            const userData = await store.hGet(`room:${roomId}:users`, userId);
            if (!userData) return;
            const u = JSON.parse(userData);
            u[field] = value;
            await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(u));
            io.to(roomId).emit('user:updated', u);
        } catch (err) { log.error({ err, roomId, field }, 'user field update failed'); }
    };

    socket.on('user:presence-update', withValidation('user:presence-update', schemas['user:presence-update'], async ({ roomId, activeTab }) => {
        await updateUserField(roomId, 'activeTab', activeTab);
    }));

    socket.on('user:status-change', withValidation('user:status-change', schemas['user:status-change'], async ({ roomId, status }) => {
        if (!isMember(roomId)) return;
        if (status === 'active') await recordActiveMinute(store, profileRepo, userId).catch(err => log.warn({ err }, 'activity recording failed'));
        await updateUserField(roomId, 'status', status);
    }));

    socket.on('pause-room', withValidation('pause-room', schemas['pause-room'], async ({ roomId }) => {
        // Member guard, matching every other room event. The workspace effect cleanup
        // fires pause-room on each re-run — including one that lands before the first
        // successful join-room — and touchRoom() would then create the config hash for a
        // room this socket never joined. See the hostId check in admitForSocket.
        if (!isMember(roomId)) return;
        // Back on the dashboard: no longer present, though membership is kept.
        socket.leave(roomId);
        await touchRoom(roomId);
        await markAbsent(roomId).catch((err) => log.error({ err, roomId }, 'pause-room failed'));
    }));

    socket.on('leave-room', withValidation('leave-room', schemas['leave-room'], async ({ roomId }) => {
        if (!isMember(roomId)) return;
        socket.leave(roomId);
        await markAbsent(roomId).catch((err) => log.error({ err, roomId }, 'leave-room failed'));
    }));

    socket.on('kick-user', withValidation('kick-user', schemas['kick-user'], async ({ roomId, targetUserId }) => {
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (!config || config.hostId !== userId) {
                log.warn({ roomId, targetUserId }, 'non-host kick attempt ignored');
                return;
            }
            if (targetUserId === userId) return; // the host ends the room instead
            // Same lock as admission, so a join in progress cannot slip past the kick.
            await lock.runExclusive(`room-admission:${roomId}`, async () => {
                if (!(await store.hGet(`room:${roomId}:users`, targetUserId))) return;
                await store.hSet(`room:${roomId}:removed`, targetUserId, Date.now().toString());
                await refreshRoomTtl(roomId);
                // Sockets leave first so nothing they send can recreate the membership.
                const sockets = (await io.in(roomId).fetchSockets()).filter((s) => s.data.userId === targetUserId);
                for (const s of sockets) s.leave(roomId);
                await store.hDel(`room:${roomId}:users`, targetUserId);
                await store.sRem(`user:${targetUserId}:rooms`, roomId);
                revoke(roomId, targetUserId);
                for (const s of sockets) s.emit('user:kicked', { userId: targetUserId });
                io.to(roomId).emit('user:kicked', { userId: targetUserId });
            });
        } catch (err) { log.error({ err, roomId }, 'kick-user failed'); }
    }));

    socket.on('terminal:output', withValidation('terminal:output', schemas['terminal:output'], ({ roomId, line }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('terminal:output', line);
    }));

    socket.on('execute-code', withValidation('execute-code', schemas['execute-code'], async ({ roomId, fileId }, ack) => {
        const deny = (kind: ExecAck['kind'], msg: string) => ack?.({ stdout: '', stderr: msg, exitCode: 1, kind });
        if (!isMember(roomId)) { deny('forbidden', 'Not a member of this room.'); return; }
        if (process.env.EXECUTOR === 'disabled') { deny('executor-down', 'Code execution is disabled for this showcase.'); return; }
        if (!(await executeLimiter.take(userId))) { deny('rate-limited', 'Rate limit reached — wait a few seconds and try again.'); return; }
        const limit = entitlementsFor(socket.data.plan).execDailyLimit;
        if (!(await consumeDailyQuota(store, 'exec', userId, limit))) {
            deny('quota', `Daily execution quota reached (${limit}/day for your plan). Resets at midnight UTC.`); return;
        }
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            const treeRaw = await store.hGet(`room:${roomId}:state`, 'files');
            const files: TreeNode[] = treeRaw ? JSON.parse(treeRaw) : [];
            const node = findNode(files, fileId);
            if (!node || node.type !== 'file') { deny('not-runnable', 'File not found in this workspace.'); return; }
            if (!config.language) { deny('not-runnable', "This room isn't fully initialized yet — try again in a moment."); return; }
            if (!runnableFile(node.name, config.language)) {
                deny('not-runnable', `This is a ${config.language} room — only .${LANGUAGE_TEMPLATES[templateKeyFor(config.language)].ext} files can run.`); return;
            }
            const code = await getFileContent(hocuspocus, store, roomId, fileId);
            const MAX_CODE_BYTES = 200_000;
            if (code.length > MAX_CODE_BYTES) { deny('not-runnable', `File is too large to run (${code.length} chars; limit ${MAX_CODE_BYTES}).`); return; }
            // In-process by default; over Redis to a worker when REDIS_URL is set —
            // same result either way (services/execQueue.ts).
            const result = await execQueue.submit({ language: config.language, code });
            ack?.({ ...result, kind: result.exitCode === 0 ? 'success' : (result.phase === 'compile' ? 'compile-error' : 'runtime-error') });
            profileRepo.incrementUsage(userId, { runs: 1 }).catch(err => log.warn({ err }, 'usage runs failed'));
        } catch (err) {
            if (err instanceof ExecBusyError) { deny('busy', 'Lots of people are running code right now. Please try again in a moment.'); return; }
            log.error({ err, roomId, fileId }, 'execute-code failed');
            deny('executor-down', 'Execution engine unreachable — start the executor (npm run piston:up) or, in Redis mode, the worker (npm run worker).');
        }
    }));

    socket.on('file:create', withValidation('file:create', schemas['file:create'], async (data) => {
        const { roomId, file, parentId } = data as { roomId: string; file: TreeNode; parentId?: string | null };
        if (!isMember(roomId)) return;
        if (await withTree(roomId, (files) => {
            if (findNode(files, file.id)) return; // resent after a reconnect
            if (countNodes(files) >= MAX_ROOM_NODES) return `A room can hold up to ${MAX_ROOM_NODES} files and folders.`;
            if (!addNodeToTree(files, parentId ?? null, file)) return 'That folder no longer exists.';
        })) {
            socket.to(roomId).emit('file:create', { file, parentId });
        }
    }));

    socket.on('file:rename', withValidation('file:rename', schemas['file:rename'], async ({ roomId, fileId, name }) => {
        if (!isMember(roomId)) return;
        if (await withTree(roomId, (files) => { updateNodeInTree(files, fileId, { name }); })) {
            socket.to(roomId).emit('file:rename', { fileId, name });
        }
    }));

    socket.on('file:delete', withValidation('file:delete', schemas['file:delete'], async ({ roomId, fileId }) => {
        if (!isMember(roomId)) return;
        if (await withTree(roomId, (files) => { deleteNodeFromTree(files, fileId); })) {
            socket.to(roomId).emit('file:delete', { fileId });
        }
    }));

    socket.on('file:move', withValidation('file:move', schemas['file:move'], async ({ roomId, fileId, targetFolderId }) => {
        if (!isMember(roomId)) return;
        if (await withTree(roomId, (files) => {
            if (!moveNodeInTree(files, fileId, targetFolderId)) return 'That item could not be moved there.';
        })) {
            socket.to(roomId).emit('file:move', { fileId, targetFolderId });
        }
    }));

    socket.on('disconnecting', (reason) => {
        clearTimeout(resyncTimer);
        if (reason === 'server shutting down') return; // everyone is about to reconnect
        const joined = [...socket.rooms].filter((roomId) => roomId !== socket.id);
        // socket.rooms empties right after this event; mark them once it has.
        socket.once('disconnect', () => {
            for (const roomId of joined) markAbsent(roomId).catch((err) => log.error({ err, roomId }, 'disconnect cleanup failed'));
        });
    });

}
