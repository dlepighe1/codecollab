import { Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import type { Store } from './services/redis';
import { resolveHocuspocusUser } from './auth';
import { LANGUAGE_TEMPLATES, templateKeyFor } from './templates';
import { logger } from './lib/logger';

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

export function createCollabServer(store: Store): Hocuspocus {
    return new Hocuspocus({
        // Batches writes: at most one store every 2s, never delayed past 10s.
        debounce: 2000,
        maxDebounce: 10000,

        onAuthenticate: async ({ token, documentName }) => {
            const userId = await resolveHocuspocusUser(token);
            const member = await store.hGet(`room:${documentName}:users`, userId);
            if (!member) {
                logger.warn({ userId, documentName }, 'hocuspocus: non-member rejected');
                throw new Error('not a room member');
            }
            return { userId };
        },

        onLoadDocument: async ({ document, documentName }) => {
            try {
                const stored = await store.hGet(`room:${documentName}:state`, 'ydoc');
                const config = await store.hGetAll(`room:${documentName}:config`);
                restoreOrSeedDoc(document, stored, config.language);
            } catch (err) {
                logger.error({ err, documentName }, 'hocuspocus: load failed');
            }
            return document;
        },

        onStoreDocument: async ({ document, documentName }) => {
            try {
                await store.hSet(`room:${documentName}:state`, 'ydoc', encodeDoc(document));
            } catch (err) {
                logger.error({ err, documentName }, 'hocuspocus: store failed');
            }
        },

        onConnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client connected');
        },
        onDisconnect: async ({ documentName }) => {
            logger.info({ documentName }, 'hocuspocus: client disconnected');
        },
    });
}
