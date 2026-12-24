import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { once, startRooms } from './roomHarness';

vi.mock('../auth', async (original) => ({
    ...(await original<typeof import('../auth')>()),
    resolveHocuspocusUser: async (token: string) => token,
}));

const ROOM = 'kick-room';

describe('removing someone from a room', () => {
    let rooms: Awaited<ReturnType<typeof startRooms>>;
    beforeEach(async () => { rooms = await startRooms(); });
    afterEach(() => rooms.close());
    const connect = (id: string) => rooms.connect(id);
    const join = (client: Parameters<typeof rooms.join>[0]) => rooms.join(client, ROOM);

    const kickedRoom = async () => {
        const host = await connect('host'), guest = await connect('guest');
        expect(await join(host)).toBe('room-state');
        expect(await join(guest)).toBe('room-state');
        const kicked = once(guest, 'user:kicked');
        host.emit('kick-user', { roomId: ROOM, targetUserId: 'guest' });
        await kicked;
        return { host, guest };
    };

    it('does not let them straight back in, even from a new connection', async () => {
        const { guest } = await kickedRoom();
        expect(await join(guest)).toBe('join-pending');
        guest.close();
        expect(await join(await connect('guest'))).toBe('join-pending');
        expect(await rooms.store.hGet(`room:${ROOM}:users`, 'guest')).toBeNull();
    });

    it('refuses them when the host is away', async () => {
        const { host, guest } = await kickedRoom();
        host.close();
        await vi.waitFor(async () => expect((await rooms.io.in(ROOM).fetchSockets()).length).toBe(0));
        expect(await join(guest)).toBe('join-denied');
    });

    it('lets the host bring them back for good', async () => {
        const { host, guest } = await kickedRoom();
        const request = once(host, 'join-request');
        await join(guest);
        expect((await request).userId).toBe('guest');
        const approved = once(guest, 'join-approved');
        host.emit('join-approve', { roomId: ROOM, targetUserId: 'guest' });
        await approved;
        guest.close();
        expect(await join(await connect('guest'))).toBe('room-state');
    });

    it('still blocks them if a late update rewrites their membership record', async () => {
        const { guest } = await kickedRoom();
        await rooms.store.hSet(`room:${ROOM}:users`, 'guest', JSON.stringify({ id: 'guest' }));
        expect(await join(guest)).toBe('join-pending');
        const hooks = rooms.collab.configuration as unknown as { onAuthenticate(p: { token: string; documentName: string }): Promise<unknown> };
        await expect(hooks.onAuthenticate({ token: 'guest', documentName: ROOM })).rejects.toThrow('not a room member');
        await expect(hooks.onAuthenticate({ token: 'host', documentName: ROOM })).resolves.toEqual({ userId: 'host' });
    });

    it('takes the room off their list and leaves everyone else alone', async () => {
        const { guest } = await kickedRoom();
        expect(await rooms.store.sMembers('user:guest:rooms')).toEqual([]);
        const list = once(guest, 'user-rooms-list');
        guest.emit('get-user-rooms');
        expect(await list).toEqual([]);
        expect(await join(await connect('other'))).toBe('room-state');
    });

    it('ignores a kick from anyone but the host, and the host kicking themselves', async () => {
        const host = await connect('host'), guest = await connect('guest');
        await join(host); await join(guest);
        guest.emit('kick-user', { roomId: ROOM, targetUserId: 'host' });
        host.emit('kick-user', { roomId: ROOM, targetUserId: 'host' });
        await new Promise((r) => setTimeout(r, 100));
        expect(await rooms.store.hGet(`room:${ROOM}:users`, 'host')).not.toBeNull();
        expect(await join(host)).toBe('room-state');
    });

    it('forgets removals when the room is deleted', async () => {
        const { host } = await kickedRoom();
        const ended = once(host, 'session-ended');
        host.emit('delete-room', { roomId: ROOM });
        await ended;
        expect(await rooms.store.exists(`room:${ROOM}:removed`)).toBe(0);
    });
});
