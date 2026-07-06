import type { Server, Socket } from 'socket.io';
import type { Store } from './services/redis';
import type { TreeNode } from './helpers/tree';
import { schemas, withValidation } from './validation';
import { addNodeToTree, deleteNodeFromTree, updateNodeInTree } from './helpers/tree';
import { templateKeyFor, LANGUAGE_TEMPLATES } from './templates';
import { TokenBucket } from './lib/rateLimit';
import { logger } from './lib/logger';
import { consumeDailyQuota } from './lib/quota';
import { entitlementsFor } from './lib/entitlements';
import type { CodeExecutor } from './services/executor';
import type { ProfileRepo } from './services/profileRepo';

const executeLimiter = new TokenBucket(5, 5 / 60); // 5 runs burst, refills at 5/min per user

export function registerRoomHandlers(io: Server, socket: Socket, store: Store, executor: CodeExecutor, profileRepo: ProfileRepo) {
    const userId = socket.data.userId as string;
    const userName = socket.data.userName as string;
    const log = logger.child({ userId, socketId: socket.id });

    // Membership = joined via join-room (socket.join). In-memory, no Redis hit per event.
    const isMember = (roomId: string) => socket.rooms.has(roomId);

    const touchRoom = async (roomId: string) => {
        try { await store.hSet(`room:${roomId}:config`, 'lastActive', Date.now().toString()); }
        catch (err) { log.error({ err, roomId }, 'failed to touch room'); }
    };

    const withTree = async (roomId: string, mutate: (files: TreeNode[]) => void) => {
        try {
            const str = await store.hGet(`room:${roomId}:state`, 'files');
            const files: TreeNode[] = str ? JSON.parse(str) : [];
            mutate(files);
            await store.hSet(`room:${roomId}:state`, 'files', JSON.stringify(files));
            await touchRoom(roomId);
        } catch (err) { log.error({ err, roomId }, 'tree mutation failed'); }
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
                await store.del(`room:${roomId}:config`);
                await store.del(`room:${roomId}:state`);
                await store.del(`room:${roomId}:users`);
                io.to(roomId).emit('session-ended');
                log.info({ roomId }, 'host deleted room');
            } else {
                await store.hDel(`room:${roomId}:users`, userId);
                io.to(roomId).emit('user:left', { userId, userName });
            }
        } catch (err) { log.error({ err, roomId }, 'delete-room failed'); }
    }));

    socket.on('join-room', withValidation('join-room', schemas['join-room'], async ({ roomId, user, config }) => {
        try {
            socket.join(roomId);
            // Identity is server-verified; payload user supplies cosmetic fields only.
            const cosmetic = (user ?? {}) as Record<string, unknown>;
            const participant = { ...cosmetic, id: userId, name: cosmetic.name ?? userName, socketId: socket.id, status: 'active', activeTab: 'editor' };
            await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(participant));
            await store.sAdd(`user:${userId}:rooms`, roomId);

            let roomConfig = await store.hGetAll(`room:${roomId}:config`);
            const timestamp = Date.now().toString();
            if (!roomConfig || Object.keys(roomConfig).length === 0) {
                roomConfig = { language: config?.language || 'javascript', name: config?.name || 'Untitled Room', type: config?.type || 'Collab', created: timestamp, lastActive: timestamp, hostId: userId };
                await store.hSet(`room:${roomId}:config`, roomConfig);
            } else {
                await store.hSet(`room:${roomId}:config`, 'lastActive', timestamp);
                roomConfig.lastActive = timestamp;
            }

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
            socket.emit('room-state', { files, whiteboard, participants });
            socket.emit('room-config', roomConfig);
            socket.to(roomId).emit('user:joined', participant);
            log.info({ roomId }, 'user joined room');
        } catch (err) {
            log.error({ err, roomId }, 'join-room failed');
            socket.emit('room-state', { files: [], whiteboard: [], participants: [] });
        }
    }));

    const updateUserField = async (roomId: string, field: 'activeTab' | 'status', value: string, emitEvent: 'user:updated' | 'user:paused') => {
        if (!isMember(roomId)) return;
        try {
            const userData = await store.hGet(`room:${roomId}:users`, userId);
            if (!userData) return;
            const u = JSON.parse(userData);
            u[field] = value;
            await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(u));
            io.to(roomId).emit(emitEvent, emitEvent === 'user:paused' ? { userId } : u);
        } catch (err) { log.error({ err, roomId, field }, 'user field update failed'); }
    };

    socket.on('user:presence-update', withValidation('user:presence-update', schemas['user:presence-update'], async ({ roomId, activeTab }) => {
        await updateUserField(roomId, 'activeTab', activeTab, 'user:updated');
    }));

    socket.on('user:status-change', withValidation('user:status-change', schemas['user:status-change'], async ({ roomId, status }) => {
        await updateUserField(roomId, 'status', status, 'user:updated');
    }));

    socket.on('pause-room', withValidation('pause-room', schemas['pause-room'], async ({ roomId }) => {
        await touchRoom(roomId);
        await updateUserField(roomId, 'status', 'paused', 'user:paused');
    }));

    socket.on('leave-room', withValidation('leave-room', schemas['leave-room'], async ({ roomId }) => {
        socket.leave(roomId);
    }));

    socket.on('kick-user', withValidation('kick-user', schemas['kick-user'], async ({ roomId, targetUserId }) => {
        try {
            const config = await store.hGetAll(`room:${roomId}:config`);
            if (!config || config.hostId !== userId) {
                log.warn({ roomId, targetUserId }, 'non-host kick attempt ignored');
                return;
            }
            io.to(roomId).emit('user:kicked', { userId: targetUserId });
            await store.hDel(`room:${roomId}:users`, targetUserId);
            // Force the kicked user's sockets out of the room.
            const sockets = await io.in(roomId).fetchSockets();
            for (const s of sockets) {
                if (s.data.userId === targetUserId) s.leave(roomId);
            }
        } catch (err) { log.error({ err, roomId }, 'kick-user failed'); }
    }));

    socket.on('terminal:output', withValidation('terminal:output', schemas['terminal:output'], ({ roomId, line }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('terminal:output', line);
    }));

    socket.on('execute-code', withValidation('execute-code', schemas['execute-code'], async ({ roomId, language, code }, ack) => {
        if (!isMember(roomId)) { ack?.({ stdout: '', stderr: 'Not a member of this room.', exitCode: 1 }); return; }
        if (!executeLimiter.tryRemove(userId)) {
            ack?.({ stdout: '', stderr: 'Rate limit reached — wait a few seconds and try again.', exitCode: 1 });
            return;
        }
        const limit = entitlementsFor(socket.data.plan).execDailyLimit;
        if (!(await consumeDailyQuota(store, 'exec', userId, limit))) {
            ack?.({ stdout: '', stderr: `Daily execution quota reached (${limit}/day for your plan). Resets at midnight UTC.`, exitCode: 1 });
            return;
        }
        try {
            const result = await executor.execute({ language, code });
            ack?.(result);
            profileRepo.incrementUsage(userId, { runs: 1 }).catch(err => log.warn({ err }, 'usage runs failed'));
        } catch (err) {
            log.error({ err, roomId, language }, 'execute-code failed');
            ack?.({ stdout: '', stderr: (err as Error).message, exitCode: 1 });
        }
    }));

    socket.on('file:create', withValidation('file:create', schemas['file:create'], async (data) => {
        const { roomId, file, parentId } = data as { roomId: string; file: TreeNode; parentId?: string | null };
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('file:create', { file, parentId });
        await withTree(roomId, (files) => { addNodeToTree(files, parentId ?? null, file); });
    }));

    socket.on('file:rename', withValidation('file:rename', schemas['file:rename'], async ({ roomId, fileId, name }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('file:rename', { fileId, name });
        await withTree(roomId, (files) => { updateNodeInTree(files, fileId, { name }); });
    }));

    socket.on('file:delete', withValidation('file:delete', schemas['file:delete'], async ({ roomId, fileId }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('file:delete', { fileId });
        await withTree(roomId, (files) => { deleteNodeFromTree(files, fileId); });
    }));

    socket.on('file:move', withValidation('file:move', schemas['file:move'], async ({ roomId, fileId, targetFolderId }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('file:move', { fileId, targetFolderId });
        await withTree(roomId, (files) => {
            const moved = deleteNodeFromTree(files, fileId);
            if (moved) addNodeToTree(files, targetFolderId, moved);
        });
    }));

    socket.on('whiteboard:draw', withValidation('whiteboard:draw', schemas['whiteboard:draw'], async ({ roomId, elements }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('whiteboard:update', { elements });
        try {
            await store.hSet(`room:${roomId}:state`, 'whiteboard', JSON.stringify(elements));
            await touchRoom(roomId);
        } catch (err) { log.error({ err, roomId }, 'whiteboard persist failed'); }
    }));

    socket.on('cursor:move-editor', withValidation('cursor:move-editor', schemas['cursor:move-editor'], ({ roomId, cursor }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('cursor:editor', cursor);
    }));

    socket.on('cursor:move-whiteboard', withValidation('cursor:move-whiteboard', schemas['cursor:move-whiteboard'], ({ roomId, cursor }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('cursor:whiteboard', cursor);
    }));

    socket.on('disconnecting', async () => {
        for (const roomId of socket.rooms) {
            if (roomId === socket.id) continue;
            try {
                const userData = await store.hGet(`room:${roomId}:users`, userId);
                if (userData) {
                    const u = JSON.parse(userData);
                    u.status = 'paused';
                    await store.hSet(`room:${roomId}:users`, userId, JSON.stringify(u));
                    socket.to(roomId).emit('user:paused', { userId });
                }
            } catch (err) { log.error({ err, roomId }, 'disconnect cleanup failed'); }
        }
    });

    // Separate from 'disconnecting' (per-room cleanup): this is per-socket accounting and must run exactly once per socket.
    socket.on('disconnect', () => {
        const connectedAt = socket.data.connectedAt as number | undefined;
        if (!connectedAt) return;
        const minutes = Math.round((Date.now() - connectedAt) / 60000);
        if (minutes > 0) profileRepo.incrementUsage(userId, { activeMinutes: minutes }).catch(err => log.warn({ err }, 'usage activeMinutes failed'));
    });
}
