import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { once, startRooms } from './roomHarness';
import { StoreProfileRepo } from '../services/profileRepo';
import { createAdminRouter } from '../admin/routes';
import { audited, readAudit } from '../admin/audit';
import type { Directory } from '../admin/directory';

const ROOM = 'admin-room';

describe('admin API', () => {
    let rooms: Awaited<ReturnType<typeof startRooms>>;
    let repo: StoreProfileRepo;
    let directory: { [K in keyof Directory]: ReturnType<typeof vi.fn> };
    let app: express.Express;

    beforeEach(async () => {
        vi.stubEnv('DEV_MODE', 'true');
        vi.stubEnv('ADMIN_USER_IDS', 'dev-boss, dev-deputy');
        rooms = await startRooms();
        repo = new StoreProfileRepo(rooms.store);
        directory = {
            search: vi.fn(async () => []), remove: vi.fn(async () => {}),
            lookup: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, { email: `${id}@x.test`, lastSignInAt: 5 }]))),
        };
        app = express();
        app.use('/api/admin', createAdminRouter({ store: rooms.store, repo, io: rooms.io, hocuspocus: rooms.collab, readiness: async () => ({ ok: true }), directory: directory as unknown as Directory }));
        for (const [userId, displayName] of [['dev-ann', 'Ann'], ['dev-bob', 'Bob'], ['dev-boss', 'Boss']]) await repo.upsertProfile({ userId, displayName });
    });
    afterEach(async () => { await rooms.close(); vi.unstubAllEnvs(); });

    const as = (req: request.Test, id = 'dev-boss') => req.set('X-Dev-User', id);
    const actions = async () => (await as(request(app).get('/api/admin/audit')).expect(200)).body.entries;

    const everyRoute = [['get', '/me'], ['get', '/overview'], ['get', '/users'], ['get', '/users/dev-ann'], ['patch', '/users/dev-ann'],
        ['delete', '/users/dev-ann'], ['get', '/rooms'], ['delete', `/rooms/${ROOM}`], ['get', '/audit']] as const;

    it.each(everyRoute)('%s %s refuses signed-out people and non-admins', async (method, path) => {
        await request(app)[method](`/api/admin${path}`).expect(401);
        const refused = await as(request(app)[method](`/api/admin${path}`), 'dev-ann').expect(403);
        expect(refused.body.userId).toBe('dev-ann');
        expect(await repo.getProfile('dev-ann')).toMatchObject({ plan: 'free' });
    });

    it('has no admins when none are configured', async () => {
        vi.stubEnv('ADMIN_USER_IDS', '');
        await as(request(app).get('/api/admin/me')).expect(403);
    });

    it('reports who is online and how many rooms are live', async () => {
        const [ann, bob] = [await rooms.connect('dev-ann'), await rooms.connect('dev-bob')];
        await rooms.join(ann, ROOM); await rooms.join(bob, ROOM);
        const { body } = await as(request(app).get('/api/admin/overview')).expect(200);
        expect(body).toMatchObject({ online: 2, liveRooms: 1, rooms: 1, users: 3, health: { ok: true } });
    });

    it('finds users by name, and by email through the sign-in directory', async () => {
        const byName = await as(request(app).get('/api/admin/users?q=ANN')).expect(200);
        expect(byName.body.users.map((u: { userId: string }) => u.userId)).toEqual(['dev-ann']);
        expect(byName.body.users[0].email).toBe('dev-ann@x.test');
        directory.search.mockResolvedValue(['dev-bob', 'never-opened-the-app']);
        const byEmail = await as(request(app).get('/api/admin/users?q=someone@x.test')).expect(200);
        expect(byEmail.body.users.map((u: { userId: string }) => u.userId)).toEqual(['dev-bob']);
    });

    it('still lists users when the sign-in directory is down', async () => {
        directory.search.mockRejectedValue(new Error('down')); directory.lookup.mockRejectedValue(new Error('down'));
        const { body } = await as(request(app).get('/api/admin/users?q=ann')).expect(200);
        expect(body.users).toHaveLength(1);
    });

    it('changes a plan and records it', async () => {
        await as(request(app).patch('/api/admin/users/dev-ann').send({ plan: 'gold' })).expect(400);
        await as(request(app).patch('/api/admin/users/nobody').send({ plan: 'pro' })).expect(404);
        await as(request(app).patch('/api/admin/users/dev-ann').send({ plan: 'pro' })).expect(204);
        expect(await repo.getPlan('dev-ann')).toBe('pro');
        expect(await actions()).toMatchObject([{ adminId: 'dev-boss', action: 'plan.change', target: 'dev-ann', detail: 'free to pro', outcome: 'done' }]);
    });

    it('never exposes code or file names', async () => {
        await rooms.join(await rooms.connect('dev-ann'), ROOM);
        const { body } = await as(request(app).get('/api/admin/rooms')).expect(200);
        expect(Object.keys(body.rooms[0]).sort()).toEqual(['hostId', 'hostName', 'id', 'language', 'lastActive', 'members', 'name', 'online', 'type']);
    });

    it('ends a room for everyone in it', async () => {
        const ann = await rooms.connect('dev-ann');
        await rooms.join(ann, ROOM);
        const ended = once(ann, 'session-ended');
        await as(request(app).delete(`/api/admin/rooms/${ROOM}`)).expect(204);
        await ended;
        await vi.waitFor(async () => expect(await rooms.io.in(ROOM).fetchSockets()).toEqual([]));
        expect(await rooms.store.exists(`room:${ROOM}:config`)).toBe(0);
        expect((await actions())[0]).toMatchObject({ action: 'room.end', target: ROOM });
        await as(request(app).delete(`/api/admin/rooms/${ROOM}`)).expect(404);
    });

    it('deletes an account with its rooms and data, and leaves other people\'s rooms running', async () => {
        const [ann, bob] = [await rooms.connect('dev-ann'), await rooms.connect('dev-bob')];
        await rooms.join(ann, ROOM);
        await rooms.join(bob, 'bobs-room'); await rooms.join(ann, 'bobs-room');
        await repo.putSettings('dev-ann', await repo.getSettings('dev-ann'));
        await repo.incrementUsage('dev-ann', { runs: 1 });
        await rooms.store.hSet('challenge:dev-ann:two-sum:v1', 'code', 'x');
        await rooms.store.hSet('challenge:dev-anna:two-sum:v1', 'code', 'x');
        const dropped = once(ann, 'disconnect');

        await as(request(app).delete('/api/admin/users/dev-ann')).expect(204);
        await dropped;
        await new Promise((r) => setTimeout(r, 100)); // let disconnect cleanup run

        expect(directory.remove).toHaveBeenCalledWith('dev-ann');
        for (const prefix of ['profile', 'settings', 'usage', 'challenge']) expect(await rooms.store.findKeys(`${prefix}:dev-ann`)).toEqual(prefix === 'challenge' ? ['challenge:dev-anna:two-sum:v1'] : []);
        expect(await rooms.store.exists('user:dev-ann:rooms')).toBe(0);
        expect(await rooms.store.exists(`room:${ROOM}:config`)).toBe(0);
        expect(Object.keys(await rooms.store.hGetAll('room:bobs-room:users'))).toEqual(['dev-bob']);
        expect(bob.connected).toBe(true);
    });

    it('erases nothing when the sign-in account cannot be deleted', async () => {
        directory.remove.mockRejectedValue(new Error('clerk down'));
        await as(request(app).delete('/api/admin/users/dev-ann')).expect(500);
        expect(await repo.getProfile('dev-ann')).not.toBeNull();
        expect((await actions())[0]).toMatchObject({ action: 'account.delete', outcome: 'failed' });
    });

    it('refuses to delete an admin', async () => {
        await as(request(app).delete('/api/admin/users/dev-boss')).expect(409);
        expect(directory.remove).not.toHaveBeenCalled();
    });

    it('does not act when the action cannot be recorded', async () => {
        vi.spyOn(rooms.store, 'hSet').mockRejectedValueOnce(new Error('read only'));
        const task = vi.fn();
        await expect(audited(rooms.store, { adminId: 'a', action: 'room.end', target: 'r' }, task)).rejects.toThrow('read only');
        expect(task).not.toHaveBeenCalled();
        expect(await readAudit(rooms.store, 10)).toEqual([]);
    });
});
