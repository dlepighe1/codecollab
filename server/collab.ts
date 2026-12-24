import { Hocuspocus } from '@hocuspocus/server';
import { Redis as HocuspocusRedis } from '@hocuspocus/extension-redis';
import * as Y from 'yjs';
import { randomUUID } from 'node:crypto';
import type { Store } from './services/redis';
import { RedisStore } from './services/redis';
import { resolveHocuspocusUser } from './auth';
import { LANGUAGE_TEMPLATES, templateKeyFor } from './templates';
import { logger } from './lib/logger';
import { createLock, type Lock } from './lib/locks';

const storeLocks = new WeakMap<Store, Lock>();
const lockFor = (store: Store) => {
    let lock = storeLocks.get(store);
    if (!lock) { lock = createLock(store); storeLocks.set(store, lock); }
    return lock;
};

// Merge snapshots under shared exclusion. A slow writer must not erase updates
// already persisted by another node. Yjs merges retain deletion information.
export async function mergeSnapshot(store: Store, roomId: string, payload: string) {
    await lockFor(store).runExclusive(`doc:${roomId}`, async () => {
        if (await store.hGet(`room:${roomId}:tombstone`, 'ended')) return;
        const old = await store.hGet(`room:${roomId}:state`, 'ydoc');
        const update = old ? Y.mergeUpdates([Buffer.from(old, 'base64'), Buffer.from(payload, 'base64')]) : Buffer.from(payload, 'base64');
        await store.hSet(`room:${roomId}:state`, 'ydoc', Buffer.from(update).toString('base64'));
    });
}

export async function tombstoneRoom(store: Store, roomId: string) {
    await lockFor(store).runExclusive(`doc:${roomId}`, async () => {
        await store.hSet(`room:${roomId}:tombstone`, 'ended', '1');
        await store.expire(`room:${roomId}:tombstone`, 30 * 24 * 60 * 60);
        await store.del(`room:${roomId}:state`);
    });
}

export const encodeDoc = (doc: Y.Doc): string =>
    Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');

// Mutates the passed doc: restore from base64 update, or seed the template.
export function restoreOrSeedDoc(doc: Y.Doc, storedBase64: string | null, language: string | undefined): void {
    if (storedBase64) {
        Y.applyUpdate(doc, Buffer.from(storedBase64, 'base64'));
        return;
    }
    const template = LANGUAGE_TEMPLATES[templateKeyFor(language)];
    const ytext = doc.getText('file:main');
    if (ytext.length === 0) ytext.insert(0, template.content);
}

// Rooms whose host ended them. A document can still be sitting in memory with a
// debounced store pending when delete-room wipes the Redis keys; without this
// tombstone that pending write lands AFTER the delete and leaves an orphan
// room:<id>:state behind.
const endedRooms = new Set<string>();
const ENDED_ROOM_MEMORY_MS = 5 * 60 * 1000;
export function markRoomEnded(roomId: string): void {
    endedRooms.add(roomId);
    failedDocuments.delete(roomId);
    setTimeout(() => endedRooms.delete(roomId), ENDED_ROOM_MEMORY_MS).unref();
}

// Counts consecutive persistence failures so /ready can report "collaboration is
// accepting edits it cannot durably save" instead of looking green while data burns.
const failedDocuments = new Map<string, number>();
export const persistenceHealth = () => ({
    consecutiveStoreFailures: [...failedDocuments.values()].reduce((sum, count) => sum + count, 0),
    degraded: failedDocuments.size > 0,
});

const STORE_ATTEMPTS = 3;
async function storeWithRetry(store: Store, documentName: string, payload: string): Promise<boolean> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= STORE_ATTEMPTS; attempt++) {
        try {
            await mergeSnapshot(store, documentName, payload);
            failedDocuments.delete(documentName);
            return true;
        } catch (err) {
            lastErr = err;
            if (attempt < STORE_ATTEMPTS) await new Promise((r) => setTimeout(r, 100 * 2 ** (attempt - 1)));
        }
    }
    failedDocuments.set(documentName, (failedDocuments.get(documentName) || 0) + 1);
    logger.error({ err: lastErr, documentName }, 'hocuspocus: store failed after retries; retaining document for recovery');
    return false;
}

// Flush every in-memory document straight to the store, bypassing the debouncer.
// Called on shutdown: Hocuspocus batches writes up to maxDebounce, so without this
// every deploy or restart silently discards the last few seconds of edits in every
// open room. Writes directly rather than via unloadDocument(), which only unloads
// (and refuses to run at all while a debounced store is still pending).
export async function flushAllDocuments(hocuspocus: Hocuspocus, store: Store): Promise<number> {
    let flushed = 0;
    for (const [documentName, document] of hocuspocus.documents) {
        if (endedRooms.has(documentName)) continue;
        try {
            await mergeSnapshot(store, documentName, encodeDoc(document as unknown as Y.Doc));
            failedDocuments.delete(documentName);
            flushed += 1;
        } catch (err) {
            failedDocuments.set(documentName, (failedDocuments.get(documentName) || 0) + 1);
            logger.error({ err, documentName }, 'shutdown flush failed for document');
        }
    }
    return flushed;
}

// Read a file's current content.
//   1. Live document in THIS process is always the freshest.
//   2. Otherwise open a direct connection, which loads the document and (with the
//      Redis extension) pulls the newest state from whichever instance has it open.
//      The old code went straight to the stored snapshot here, which on a second
//      instance meant running code up to maxDebounce (10s) out of date.
//   3. If synchronization fails, refuse execution instead of running stale code.
export async function getFileContent(hocuspocus: Hocuspocus, store: Store, roomId: string, fileId: string): Promise<string> {
    const live = hocuspocus.documents.get(roomId);
    if (live) return live.getText(`file:${fileId}`).toString();

    try {
        const direct = await hocuspocus.openDirectConnection(roomId);
        try {
            let text = '';
            await direct.transact((document) => { text = document.getText(`file:${fileId}`).toString(); });
            return text;
        } finally {
            await direct.disconnect().catch((err) => logger.warn({ err, roomId }, 'direct connection disconnect failed'));
        }
    } catch (err) {
        logger.warn({ err, roomId }, 'direct document read failed; refusing stale execution');
        throw new Error('Current document unavailable; retry after synchronization.');
    }
}

export const INSTANCE_ID = process.env.INSTANCE_ID || `${process.pid}-${randomUUID().slice(0, 8)}`;

export function revokeCollabConnections(hocuspocus: Hocuspocus, roomId: string, userId?: string) {
    for (const connection of hocuspocus.documents.get(roomId)?.getConnections() ?? []) {
        if (!userId || connection.context?.userId === userId) connection.close();
    }
}

export function createCollabServer(store: Store): Hocuspocus {
    const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
    const persist = async (documentName: string, document: Y.Doc) => {
        const saved = await storeWithRetry(store, documentName, encodeDoc(document));
        if (saved) {
            clearTimeout(retryTimers.get(documentName));
            retryTimers.delete(documentName);
        } else if (!retryTimers.has(documentName)) {
            const timer = setTimeout(async () => {
                retryTimers.delete(documentName);
                const live = server.documents.get(documentName);
                if (!live) return;
                await persist(documentName, live);
                // beforeUnloadDocument keeps failed writes in memory. Successful
                // retries can release disconnected rooms through the normal guard.
                await server.unloadDocument(live).catch(err => logger.warn({ err, documentName }, 'recovered document unload failed'));
            }, 5000);
            timer.unref();
            retryTimers.set(documentName, timer);
        }
    };
    const extensions = [];
    // Multi-instance Yjs: without this, two instances each hold their own copy of a
    // room's document and neither sees the other's edits, so users on different
    // nodes silently diverge and the last store wins. Opt-in, so a single-instance
    // deployment keeps exactly the behaviour it has today.
    if (process.env.MULTI_INSTANCE === 'true') {
        if (!(store instanceof RedisStore)) {
            throw new Error('MULTI_INSTANCE=true requires REDIS_URL: Yjs documents cannot be shared between instances without it.');
        }
        const redisStore = store;
        extensions.push(new HocuspocusRedis({
            identifier: INSTANCE_ID,
            prefix: 'codecollab',
            // Own connections, tracked by the store so shutdown closes them.
            createClient: () => redisStore.createConnection({ maxRetriesPerRequest: null }) as never,
        }));
        logger.info({ instanceId: INSTANCE_ID }, 'hocuspocus: Redis extension enabled (multi-instance)');
    }

    const server = new Hocuspocus({
        // Batches writes: at most one store every 2s, never delayed past 10s.
        debounce: 2000,
        maxDebounce: 10000,
        extensions,

        onAuthenticate: async ({ token, documentName }) => {
            const userId = await resolveHocuspocusUser(token);
            const member = await store.hGet(`room:${documentName}:users`, userId);
            // A kick is final until the host approves a return, even if a late presence
            // write put the membership record back.
            if (!member || await store.hGet(`room:${documentName}:removed`, userId)) {
                logger.warn({ userId, documentName }, 'hocuspocus: non-member rejected');
                throw new Error('not a room member');
            }
            return { userId };
        },

        beforeHandleMessage: async ({ context, documentName, update }) => {
            if (update.byteLength > 2_000_000) throw new Error('Document update exceeds room limit');
            if (!context?.userId || !(await store.hGet(`room:${documentName}:users`, context.userId))) {
                throw new Error('Room membership has ended');
            }
        },

        // Fails CLOSED. Swallowing a load error handed the client an EMPTY document,
        // which the debounced store then wrote back over the room's real content: a
        // transient Redis blip permanently destroyed the room's code. Throwing here
        // rejects the connection instead, and the provider reconnects and retries.
        onLoadDocument: async ({ document, documentName }) => {
            let stored: string | null = null;
            let config: Record<string, string> = {};
            try {
                // Persist one canonical seed before allowing another node to load.
                // Independent template inserts have different CRDT identities and
                // would otherwise merge into duplicated template text.
                await lockFor(store).runExclusive(`doc:${documentName}`, async () => {
                    if (await store.hGet(`room:${documentName}:tombstone`, 'ended')) throw new Error('Room has ended');
                    stored = await store.hGet(`room:${documentName}:state`, 'ydoc');
                    config = await store.hGetAll(`room:${documentName}:config`);
                    if (!stored) {
                        const seed = new Y.Doc();
                        restoreOrSeedDoc(seed, null, config.language);
                        stored = encodeDoc(seed);
                        seed.destroy();
                        await store.hSet(`room:${documentName}:state`, 'ydoc', stored);
                    }
                });
            } catch (err) {
                logger.error({ err, documentName }, 'hocuspocus: load failed; refusing the connection rather than serving an empty document');
                throw new Error('document store unavailable');
            }
            try {
                restoreOrSeedDoc(document, stored, config.language);
            } catch (err) {
                // A corrupt or truncated stored update. Seeding the template here would
                // overwrite whatever is still recoverable, so refuse and keep the bytes.
                logger.error({ err, documentName }, 'hocuspocus: stored document is unreadable; refusing the connection');
                throw new Error('document is corrupt');
            }
            return document;
        },

        onStoreDocument: async ({ document, documentName }) => {
            if (endedRooms.has(documentName)) {
                logger.info({ documentName }, 'hocuspocus: skipping store for an ended room');
                return;
            }
            await persist(documentName, document);
        },

        beforeUnloadDocument: async ({ documentName }) => {
            if (failedDocuments.has(documentName) && !endedRooms.has(documentName)) {
                throw new Error('Unsaved document retained until storage recovers');
            }
        },
        onDestroy: async () => {
            for (const timer of retryTimers.values()) clearTimeout(timer);
            retryTimers.clear();
        },

        onConnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client connected');
        },
        onDisconnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client disconnected');
        },
    });
    return server;
}
