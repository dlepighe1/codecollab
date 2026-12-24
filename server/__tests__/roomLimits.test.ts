import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { once, startRooms, type Client } from './roomHarness';
import { schemas } from '../validation';
import { countNodes, moveNodeInTree, type TreeNode } from '../helpers/tree';

let rooms: Awaited<ReturnType<typeof startRooms>>;
beforeEach(async () => { rooms = await startRooms(); });
afterEach(() => rooms.close());

const record = async (roomId: string, id: string) => JSON.parse((await rooms.store.hGet(`room:${roomId}:users`, id)) ?? 'null');
const longGone = async (roomId: string, id: string) => {
    await vi.waitFor(async () => expect((await record(roomId, id)).pausedAt).toBeTypeOf('number'));
    await rooms.store.hSet(`room:${roomId}:users`, id, JSON.stringify({ ...(await record(roomId, id)), pausedAt: Date.now() - 120_000 }));
};

describe('room allowance', () => {
    it('counts rooms you host, not rooms you visit', async () => {
        for (const n of [1, 2]) expect(await rooms.join(await rooms.connect(`host${n}`), `theirs${n}`)).toBe('room-state');
        const me = await rooms.connect('me', 'free');
        for (const n of [1, 2]) expect(await rooms.join(me, `theirs${n}`)).toBe('room-state');
        for (const n of [1, 2]) expect(await rooms.join(me, `mine${n}`)).toBe('room-state');
        expect(await rooms.join(me, 'mine3')).toBe('join-denied');
    });

    it('holds when several rooms are created at once', async () => {
        const tabs = await Promise.all([1, 2, 3, 4, 5].map(() => rooms.connect('me', 'free')));
        const answers = await Promise.all(tabs.map((tab, i) => rooms.join(tab, `burst${i}`)));
        expect(answers.filter((a) => a === 'room-state')).toHaveLength(2);
    });
});

describe('room seats', () => {
    const fill = async () => {
        const people: Record<string, Client> = {};
        for (const id of ['host', 'a', 'b', 'c']) {
            people[id] = await rooms.connect(id);
            expect(await rooms.join(people[id], 'full')).toBe('room-state');
        }
        return people;
    };

    it('stays full while everyone is there', async () => {
        await fill();
        expect(await rooms.join(await rooms.connect('d'), 'full')).toBe('join-denied');
    });

    it('gives the seat of someone who closed their tab to a newcomer', async () => {
        const people = await fill();
        people.a.close();
        await longGone('full', 'a');
        const left = once(people.host, 'user:left');
        expect(await rooms.join(await rooms.connect('d'), 'full')).toBe('room-state');
        expect((await left).userId).toBe('a');
        expect(await rooms.join(await rooms.connect('a'), 'full')).toBe('join-denied');
    });

    it('frees the seat of someone who went back to the dashboard', async () => {
        const people = await fill();
        people.b.emit('pause-room', { roomId: 'full' });
        await longGone('full', 'b');
        expect(await rooms.join(await rooms.connect('d'), 'full')).toBe('room-state');
    });

    it('holds the seat through a brief disconnect', async () => {
        const people = await fill();
        people.a.close();
        await vi.waitFor(async () => expect((await record('full', 'a')).status).toBe('paused'));
        expect(await rooms.join(await rooms.connect('d'), 'full')).toBe('join-denied');
        expect(await rooms.join(await rooms.connect('a'), 'full')).toBe('room-state');
        expect((await record('full', 'a')).pausedAt).toBeUndefined();
    });

    it('starts the clock for someone lost in a server crash instead of holding the seat forever', async () => {
        const people = await fill();
        people.a.close();
        await vi.waitFor(async () => expect((await record('full', 'a')).status).toBe('paused'));
        await rooms.store.hSet('room:full:users', 'a', JSON.stringify({ id: 'a', status: 'active' }));
        const d = await rooms.connect('d');
        expect(await rooms.join(d, 'full')).toBe('join-denied');
        await longGone('full', 'a');
        expect(await rooms.join(d, 'full')).toBe('room-state');
    });

    it('does not mark someone away when only one of their tabs closes', async () => {
        const people = await fill();
        const secondTab = await rooms.connect('a');
        await rooms.join(secondTab, 'full');
        people.a.close();
        await new Promise((r) => setTimeout(r, 100));
        expect((await record('full', 'a')).status).toBe('active');
    });

    it('never gives away the host seat', async () => {
        const people = await fill();
        people.host.close();
        await longGone('full', 'host');
        expect(await rooms.join(await rooms.connect('d'), 'full')).toBe('join-denied');
    });
});

describe('flooding', () => {
    const files = async (): Promise<TreeNode[]> => JSON.parse((await rooms.store.hGet('room:r:state', 'files')) ?? '[]');
    const create = (client: Client, id: string) => client.emit('file:create', { roomId: 'r', file: { id, name: `${id}.js`, type: 'file' }, parentId: null });

    it('stops one member creating thousands of files, and puts their screen right', async () => {
        const host = await rooms.connect('host');
        await rooms.join(host, 'r');
        const rejected = once(host, 'file:rejected');
        for (let i = 0; i < 3000; i++) create(host, `f${i}`);
        expect(((await rejected).files as TreeNode[]).length).toBeLessThan(60);
        expect(countNodes(await files())).toBeLessThan(60);
        expect(await rooms.join(await rooms.connect('guest'), 'r')).toBe('room-state');
    });

    it('caps the number of files in a room', async () => {
        const host = await rooms.connect('host');
        await rooms.join(host, 'r');
        await rooms.store.hSet('room:r:state', 'files', JSON.stringify(Array.from({ length: 500 }, (_, i) => ({ id: `n${i}`, name: 'x.js', type: 'file' }))));
        const rejected = once(host, 'file:rejected');
        create(host, 'one-more');
        expect((await rejected).reason).toMatch(/500/);
        expect(await files()).toHaveLength(500);
    });

    it('accepts normal use, and ignores a repeated create', async () => {
        const host = await rooms.connect('host');
        await rooms.join(host, 'r');
        for (let i = 0; i < 20; i++) create(host, `f${i}`);
        create(host, 'f0');
        await vi.waitFor(async () => expect(countNodes(await files())).toBe(21));
    });

    it('survives an absurdly nested folder', () => {
        let file: unknown = { id: 'x', name: 'x', type: 'folder', children: [] };
        for (let i = 0; i < 15_000; i++) file = { id: 'x', name: 'x', type: 'folder', children: [file] };
        expect(schemas['file:create'].safeParse({ roomId: 'r', file, parentId: null }).success).toBe(false);
        expect(schemas['file:create'].safeParse({ roomId: 'r', file: { id: 'x', name: 'x', type: 'folder', children: [], isOpen: true } }).success).toBe(true);
    });
});

describe('moving files', () => {
    const tree = (): TreeNode[] => [{ id: 'dir', name: 'dir', type: 'folder', children: [{ id: 'sub', name: 'sub', type: 'folder', children: [] }] }, { id: 'f', name: 'f.js', type: 'file' }];
    it('moves into a folder and back to the top', () => {
        const t = tree();
        expect(moveNodeInTree(t, 'f', 'sub')).toBe(true);
        expect(t[0].children![0].children![0].id).toBe('f');
        expect(moveNodeInTree(t, 'f', null)).toBe(true);
        expect(t.map((n) => n.id)).toEqual(['dir', 'f']);
    });
    it.each([['a deleted folder', 'f', 'gone'], ['itself', 'dir', 'dir'], ['its own subfolder', 'dir', 'sub'], ['a file', 'dir', 'f']])('refuses to move into %s without losing anything', (_, id, target) => {
        const t = tree();
        expect(moveNodeInTree(t, id, target)).toBe(false);
        expect(t).toEqual(tree());
    });
});
