import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import {
    restoreOrSeedDoc, encodeDoc, createCollabServer, flushAllDocuments,
    markRoomEnded, persistenceHealth, mergeSnapshot, tombstoneRoom, revokeCollabConnections,
} from '../collab';
import type { Store } from '../services/redis';
import { InMemoryStore } from '../services/redis';

describe('restoreOrSeedDoc', () => {
    it('does not resurrect ended rooms from another servers late snapshot', async () => {
        const store = new InMemoryStore(); const doc = new Y.Doc();
        doc.getText('file:main').insert(0, 'private');
        await mergeSnapshot(store, 'deleted', encodeDoc(doc));
        await tombstoneRoom(store, 'deleted');
        await mergeSnapshot(store, 'deleted', encodeDoc(doc));
        expect(await store.hGet('room:deleted:state', 'ydoc')).toBeNull();
    });
    it('closes the revoked users document connection while leaving peers connected', () => {
        const closed: string[] = [];
        const connections = ['a', 'b'].map(userId => ({ context: { userId }, close: () => closed.push(userId) }));
        const server = { documents: new Map([['r', { getConnections: () => connections }]]) } as unknown as ReturnType<typeof createCollabServer>;
        revokeCollabConnections(server, 'r', 'a');
        expect(closed).toEqual(['a']);
    });
    it('uses one canonical seed for simultaneous loads on different servers', async () => {
        const store = fakeStore();
        const a = new Y.Doc(); const b = new Y.Doc();
        await Promise.all([a, b].map(document => hooks(createCollabServer(store)).onLoadDocument({ document, documentName: 'shared-new' })));
        Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
        expect(a.getText('file:main').toString()).toBe('console.log("Hello CodeCollab!");');
    });
    it('merges concurrent snapshots instead of replacing another writers edits', async () => {
        const store = fakeStore();
        const a = new Y.Doc(); const b = new Y.Doc();
        a.getText('file:main').insert(0, 'base');
        Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
        a.getText('file:main').insert(4, '-a'); b.getText('file:main').insert(0, 'b-');
        await Promise.all([mergeSnapshot(store, 'merge', encodeDoc(a)), mergeSnapshot(store, 'merge', encodeDoc(b))]);
        const result = new Y.Doc(); restoreOrSeedDoc(result, await store.hGet('room:merge:state', 'ydoc'), 'javascript');
        expect(result.getText('file:main').toString()).toBe('b-base-a');
    });
    it('seeds the main file template when no stored state exists', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'python');
        expect(doc.getText('file:main').toString()).toBe('print("Hello CodeCollab!")');
    });

    it('restores a stored doc instead of seeding', () => {
        const original = new Y.Doc();
        original.getText('file:main').insert(0, 'my edited code');
        const stored = encodeDoc(original);

        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, stored, 'python');
        expect(doc.getText('file:main').toString()).toBe('my edited code');
    });

    it('falls back to javascript for unknown languages', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'brainfuck');
        expect(doc.getText('file:main').toString()).toContain('console.log');
    });
});

// A store whose failure modes we can steer. Only the methods the collab hooks touch.
function fakeStore(overrides: Partial<Record<'hGet' | 'hGetAll' | 'hSet', unknown>> = {}) {
    const hashes = new Map<string, Record<string, string>>();
    const store = {
        hashes,
        async hGet(key: string, field: string) { return hashes.get(key)?.[field] ?? null; },
        async hGetAll(key: string) { return hashes.get(key) ?? {}; },
        async hSet(key: string, field: string | Record<string, string>, value?: string) {
            const hash = hashes.get(key) ?? {};
            if (typeof field === 'object') Object.assign(hash, field);
            else hash[field] = value ?? '';
            hashes.set(key, hash);
            return 1;
        },
        ...overrides,
    };
    return store as typeof store & Store;
}

const hooks = (server: ReturnType<typeof createCollabServer>) =>
    server.configuration as unknown as {
        onLoadDocument: (p: { document: Y.Doc; documentName: string }) => Promise<unknown>;
        onStoreDocument: (p: { document: Y.Doc; documentName: string }) => Promise<unknown>;
        beforeUnloadDocument: (p: { documentName: string }) => Promise<unknown>;
        onDestroy: () => Promise<unknown>;
    };

describe('onLoadDocument fails closed', () => {
    it('seeds a brand-new room from the template', async () => {
        const store = fakeStore();
        await store.hSet('room:new-room:config', 'language', 'python');
        const doc = new Y.Doc();
        await hooks(createCollabServer(store)).onLoadDocument({ document: doc, documentName: 'new-room' });
        expect(doc.getText('file:main').toString()).toBe('print("Hello CodeCollab!")');
    });

    it('restores existing content instead of reseeding', async () => {
        const original = new Y.Doc();
        original.getText('file:main').insert(0, 'const answer = 42');
        const store = fakeStore();
        await store.hSet('room:live-room:state', 'ydoc', encodeDoc(original));
        const doc = new Y.Doc();
        await hooks(createCollabServer(store)).onLoadDocument({ document: doc, documentName: 'live-room' });
        expect(doc.getText('file:main').toString()).toBe('const answer = 42');
    });

    // The bug this guards: swallowing the error handed the client an EMPTY document,
    // and the debounced store then wrote that emptiness back over the real content.
    // A momentary Redis blip permanently destroyed a whole room of code.
    it('refuses the connection when the store cannot be read', async () => {
        const store = fakeStore({ hGet: async () => { throw new Error('ECONNRESET'); } });
        const doc = new Y.Doc();
        await expect(hooks(createCollabServer(store)).onLoadDocument({ document: doc, documentName: 'blip-room' }))
            .rejects.toThrow(/store unavailable/);
        expect(doc.getText('file:main').toString()).toBe('');
    });

    it('refuses the connection when the stored update is corrupt, keeping the bytes for recovery', async () => {
        const store = fakeStore();
        await store.hSet('room:corrupt-room:state', 'ydoc', Buffer.from('not a yjs update').toString('base64'));
        await expect(hooks(createCollabServer(store)).onLoadDocument({ document: new Y.Doc(), documentName: 'corrupt-room' }))
            .rejects.toThrow(/corrupt/);
        expect(store.hashes.get('room:corrupt-room:state')?.ydoc).toBeTruthy();
    });
});

describe('onStoreDocument', () => {
    it('persists the document', async () => {
        const store = fakeStore();
        const doc = new Y.Doc();
        doc.getText('file:main').insert(0, 'hello');
        await hooks(createCollabServer(store)).onStoreDocument({ document: doc, documentName: 'store-room' });
        expect(store.hashes.get('room:store-room:state')?.ydoc).toBeTruthy();
    });

    // A store queued before delete-room lands after it, recreating state for a room
    // the host already ended.
    it('skips a room the host has ended', async () => {
        const store = fakeStore();
        markRoomEnded('ended-room');
        await hooks(createCollabServer(store)).onStoreDocument({ document: new Y.Doc(), documentName: 'ended-room' });
        expect(store.hashes.has('room:ended-room:state')).toBe(false);
    });

    it('retries a failing write before giving up, and reports persistence as degraded', async () => {
        let attempts = 0;
        const store = fakeStore({ hSet: async () => { attempts += 1; throw new Error('write failed'); } });
        const server = createCollabServer(store);
        for (let i = 0; i < 3; i++) {
            await hooks(server).onStoreDocument({ document: new Y.Doc(), documentName: `flaky-room-${i}` });
        }
        expect(attempts).toBe(9); // 3 attempts per store
        expect(persistenceHealth().degraded).toBe(true);

        // A different room saving must not hide these unsaved documents.
        const healthy = createCollabServer(fakeStore());
        await hooks(healthy).onStoreDocument({ document: new Y.Doc(), documentName: 'healthy-room' });
        expect(persistenceHealth().degraded).toBe(true);
        await expect(hooks(server).beforeUnloadDocument({ documentName: 'flaky-room-0' })).rejects.toThrow(/retained/);
        for (let i = 0; i < 3; i++) {
            await hooks(healthy).onStoreDocument({ document: new Y.Doc(), documentName: `flaky-room-${i}` });
        }
        expect(persistenceHealth().degraded).toBe(false);
        await hooks(server).onDestroy();
    });

    it('retries the latest retained document after storage recovers without a connected client', async () => {
        vi.useFakeTimers();
        let offline = true;
        const store = fakeStore();
        const write = store.hSet.bind(store);
        store.hSet = async (...args: Parameters<typeof write>) => {
            if (offline) throw new Error('offline');
            return write(...args);
        };
        const server = createCollabServer(store);
        const unload = vi.spyOn(server, 'unloadDocument').mockResolvedValue(undefined);
        const document = new Y.Doc();
        document.getText('file:main').insert(0, 'retained');
        server.documents.set('retry-room', document as never);
        try {
            const saving = hooks(server).onStoreDocument({ document, documentName: 'retry-room' });
            await vi.advanceTimersByTimeAsync(300);
            await saving;
            await expect(hooks(server).beforeUnloadDocument({ documentName: 'retry-room' })).rejects.toThrow(/retained/);
            document.getText('file:main').insert(8, ' latest');
            offline = false;
            await vi.advanceTimersByTimeAsync(5000);
            const restored = new Y.Doc();
            restoreOrSeedDoc(restored, await store.hGet('room:retry-room:state', 'ydoc'), 'javascript');
            expect(restored.getText('file:main').toString()).toBe('retained latest');
            expect(unload).toHaveBeenCalled();
            await expect(hooks(server).beforeUnloadDocument({ documentName: 'retry-room' })).resolves.toBeUndefined();
        } finally {
            await hooks(server).onDestroy();
            vi.useRealTimers();
        }
    });
});

describe('flushAllDocuments', () => {
    it('writes every open document, bypassing the debouncer', async () => {
        const store = fakeStore();
        const server = createCollabServer(store);
        for (const name of ['room-a', 'room-b']) {
            const doc = new Y.Doc();
            doc.getText('file:main').insert(0, `code for ${name}`);
            server.documents.set(name, doc as never);
        }
        expect(await flushAllDocuments(server, store)).toBe(2);

        const restored = new Y.Doc();
        restoreOrSeedDoc(restored, store.hashes.get('room:room-a:state')!.ydoc, 'javascript');
        expect(restored.getText('file:main').toString()).toBe('code for room-a');
    });

    it('does not resurrect a room the host ended', async () => {
        const store = fakeStore();
        const server = createCollabServer(store);
        server.documents.set('flush-ended-room', new Y.Doc() as never);
        markRoomEnded('flush-ended-room');
        expect(await flushAllDocuments(server, store)).toBe(0);
        expect(store.hashes.has('room:flush-ended-room:state')).toBe(false);
    });

    it('keeps going when one document fails to write', async () => {
        let calls = 0;
        const store = fakeStore({
            hSet: async () => { calls += 1; if (calls === 1) throw new Error('write failed'); return 1; },
        });
        const server = createCollabServer(store);
        server.documents.set('bad-room', new Y.Doc() as never);
        server.documents.set('good-room', new Y.Doc() as never);
        expect(await flushAllDocuments(server, store)).toBe(1);
    });
});
