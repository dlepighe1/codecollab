import express, { Router, type NextFunction, type Response } from 'express';
import type { Server } from 'socket.io';
import type { Hocuspocus } from '@hocuspocus/server';
import { z } from 'zod';
import { authenticateRequest, type AuthedRequest } from '../auth';
import { logger } from '../lib/logger';
import { endRoom, removeUserFromRooms } from '../rooms';
import { DEAD_KEY, JOBS_KEY, PROCESSING_KEY } from '../services/execQueue';
import type { Profile, ProfileRepo } from '../services/profileRepo';
import { RedisStore, type Store } from '../services/redis';
import { audited, readAudit } from './audit';
import type { Account, Directory } from './directory';

const PAGE = 50;

// The server's own list, so nobody can make themselves an admin through the app.
export const adminIds = (): string[] =>
    (process.env.ADMIN_USER_IDS || '').split(',').map((id) => id.trim()).filter(Boolean);

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
    res.setHeader('Cache-Control', 'no-store');
    if (adminIds().includes(req.userId!)) return next();
    logger.warn({ userId: req.userId }, 'admin access refused');
    // Their own id, which is what has to be added to ADMIN_USER_IDS.
    res.status(403).json({ error: 'This account is not an administrator.', userId: req.userId });
}

export interface AdminDeps {
    store: Store;
    repo: ProfileRepo;
    io: Server;
    hocuspocus: Hocuspocus;
    readiness: () => Promise<{ ok: boolean }>;
    directory: Directory | null;
}

export function createAdminRouter({ store, repo, io, hocuspocus, readiness, directory }: AdminDeps): Router {
    const router = Router();
    router.use(authenticateRequest, requireAdmin, express.json({ limit: '10kb' }));

    // Who is connected and where, across all instances. null when an instance does not answer.
    const live = async () => {
        try {
            const users = new Set<string>();
            const rooms = new Map<string, Set<string>>();
            for (const s of await io.fetchSockets()) {
                users.add(s.data.userId);
                for (const room of s.rooms) {
                    if (room === s.id) continue;
                    if (!rooms.has(room)) rooms.set(room, new Set());
                    rooms.get(room)!.add(s.data.userId);
                }
            }
            return { users, rooms };
        } catch (err) {
            logger.warn({ err }, 'admin: live connections unavailable');
            return null;
        }
    };

    // Names and counts only. Code, file names and drawings stay private to the room.
    const readRoom = async (roomId: string, online: Awaited<ReturnType<typeof live>>) => {
        const [config, users] = await Promise.all([store.hGetAll(`room:${roomId}:config`), store.hGetAll(`room:${roomId}:users`)]);
        if (!config.hostId) return null;
        let hostName = '';
        try { hostName = JSON.parse(users[config.hostId] ?? '{}').name ?? ''; } catch { /* shown by id */ }
        return {
            id: roomId, name: config.name, type: config.type, language: config.language, hostId: config.hostId, hostName,
            lastActive: Number(config.lastActive || config.created) || 0,
            members: Object.keys(users).length,
            online: online ? online.rooms.get(roomId)?.size ?? 0 : null,
        };
    };

    const redisStats = async () => {
        if (!(store instanceof RedisStore)) return null;
        try {
            const client = store.client();
            const [info, waiting, running, failed] = await Promise.all([client.info('memory'), client.llen(JOBS_KEY), client.llen(PROCESSING_KEY), client.llen(DEAD_KEY)]);
            const bytes = (name: string) => Number(info.match(new RegExp(`^${name}:(\\d+)`, 'm'))?.[1]) || 0;
            return { usedBytes: bytes('used_memory'), maxBytes: bytes('maxmemory'), queue: { waiting, running, failed } };
        } catch (err) {
            logger.warn({ err }, 'admin: redis stats unavailable');
            return null;
        }
    };

    // Clerk being down must not take the user list with it.
    const accounts = async (ids: string[]): Promise<Map<string, Account>> => {
        try { return await directory?.lookup(ids) ?? new Map(); }
        catch (err) { logger.warn({ err }, 'admin: sign-in account lookup failed'); return new Map(); }
    };

    router.get('/me', (req: AuthedRequest, res) => { res.json({ userId: req.userId, signInAccounts: !!directory }); });

    router.get('/overview', async (_req, res) => {
        const [health, online, redis, rooms, users] = await Promise.all([
            readiness(), live(), redisStats(), store.findKeys('room:', ':config'), repo.listProfiles('', 1),
        ]);
        res.json({
            health, redis,
            online: online?.users.size ?? null, liveRooms: online?.rooms.size ?? null,
            rooms: rooms.length, users: users.total,
            process: { uptimeSeconds: Math.round(process.uptime()), memoryBytes: process.memoryUsage().rss },
        });
    });

    router.get('/users', async (req, res) => {
        const query = String(req.query.q ?? '').trim().slice(0, 100);
        const [found, online, byAccount] = await Promise.all([
            repo.listProfiles(query, PAGE), live(),
            query && directory ? directory.search(query).catch((err) => { logger.warn({ err }, 'admin: account search failed'); return [] as string[]; }) : [],
        ]);
        const seen = new Set(found.profiles.map((p) => p.userId));
        const extra = (await Promise.all(byAccount.filter((id) => !seen.has(id)).map((id) => repo.getProfile(id)))).filter((p): p is Profile => !!p);
        const profiles = [...extra, ...found.profiles].slice(0, PAGE);
        const details = await accounts(profiles.map((p) => p.userId));
        const admins = adminIds();
        res.json({
            total: Math.max(found.total, profiles.length),
            users: profiles.map((p) => ({
                userId: p.userId, displayName: p.displayName, plan: p.plan, email: details.get(p.userId)?.email ?? '',
                online: online ? online.users.has(p.userId) : null, admin: admins.includes(p.userId),
            })),
        });
    });

    router.use('/users/:id', async (req, res, next) => {
        const profile = await repo.getProfile(req.params.id);
        if (!profile) { res.status(404).json({ error: 'No such user.' }); return; }
        res.locals.profile = profile;
        next();
    });

    router.get('/users/:id', async (req, res) => {
        const { userId, displayName, plan } = res.locals.profile as Profile;
        const [usage, details, online, roomIds] = await Promise.all([repo.getUsage(userId, 30), accounts([userId]), live(), store.sMembers(`user:${userId}:rooms`)]);
        const rooms = (await Promise.all(roomIds.map((id) => readRoom(id, online)))).filter((room) => room !== null);
        res.json({
            userId, displayName, plan, ...(details.get(userId) ?? { email: '', lastSignInAt: null }),
            online: online ? online.users.has(userId) : null, admin: adminIds().includes(userId), usage, rooms,
        });
    });

    router.patch('/users/:id', async (req: AuthedRequest, res) => {
        const parsed = z.object({ plan: z.enum(['free', 'pro']) }).strict().safeParse(req.body);
        if (!parsed.success) { res.status(400).json({ error: 'Plan must be free or pro.' }); return; }
        const { userId, plan } = res.locals.profile as Profile;
        await audited(store, { adminId: req.userId!, action: 'plan.change', target: userId, detail: `${plan} to ${parsed.data.plan}` },
            () => repo.setPlan(userId, parsed.data.plan));
        res.status(204).end();
    });

    router.delete('/users/:id', async (req: AuthedRequest, res) => {
        const { userId } = res.locals.profile as Profile;
        if (adminIds().includes(userId)) { res.status(409).json({ error: 'Remove this person from ADMIN_USER_IDS before deleting the account.' }); return; }
        await audited(store, { adminId: req.userId!, action: 'account.delete', target: userId }, async () => {
            // Sign-in first: if Clerk refuses, nothing has been lost, and they cannot
            // come back while the rest is being erased.
            await directory?.remove(userId);
            await removeUserFromRooms(io, store, hocuspocus, userId);
            // Daily limits and activity markers also name the user, but expire within a day.
            for (const key of await store.findKeys(`challenge:${userId}:`)) await store.del(key);
            // Last, so a failure part way leaves the user listed and the delete repeatable.
            await repo.deleteUser(userId);
        });
        res.status(204).end();
    });

    router.get('/rooms', async (req, res) => {
        const query = String(req.query.q ?? '').trim().slice(0, 100).toLowerCase();
        const [keys, online] = await Promise.all([store.findKeys('room:', ':config'), live()]);
        const all = await Promise.all(keys.map((key) => readRoom(key.slice('room:'.length, -':config'.length), online)));
        const rooms = all.filter((room) => room !== null)
            .filter((room) => [room.id, room.name, room.hostId, room.hostName].join('\n').toLowerCase().includes(query))
            .sort((a, b) => (b.online ?? 0) - (a.online ?? 0) || b.lastActive - a.lastActive);
        res.json({ total: rooms.length, rooms: rooms.slice(0, PAGE) });
    });

    router.delete('/rooms/:id', async (req: AuthedRequest, res) => {
        const roomId = String(req.params.id);
        const hostId = await store.hGet(`room:${roomId}:config`, 'hostId');
        if (!hostId) { res.status(404).json({ error: 'No such room.' }); return; }
        await audited(store, { adminId: req.userId!, action: 'room.end', target: roomId, detail: `hosted by ${hostId}` },
            () => endRoom(io, store, hocuspocus, roomId, 'This room was closed by an administrator.'));
        res.status(204).end();
    });

    router.get('/audit', async (_req, res) => { res.json({ entries: await readAudit(store, 200) }); });

    router.use((_req, res) => { res.status(404).json({ error: 'Not found.' }); });
    return router;
}
