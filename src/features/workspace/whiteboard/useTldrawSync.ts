import { useEffect } from 'react';
import type * as Y from 'yjs';
import { useEditor } from '@tldraw/tldraw';
import type { TLRecord } from '@tldraw/tldraw';
import {
    TLDRAW_MAP_KEY,
    YJS_ORIGIN,
    writeDiffToYMap,
    applyYMapEvent,
    hydrate,
    type RecordSink,
    type StoreDiff,
} from './tldrawYjsBinding';

/**
 * Binds the tldraw editor in scope to a Y.Map on `ydoc`.
 *
 * Must be called from a component rendered INSIDE <Tldraw>, because it reads the
 * editor from tldraw's context.
 *
 * No-ops until `isSynced`. In a playground room (no provider) `isSynced` is true
 * immediately, so the board hydrates from the local doc and works offline.
 */
export function useTldrawSync(ydoc: Y.Doc | null, isSynced: boolean): void {
    const editor = useEditor();

    useEffect(() => {
        if (!editor || !ydoc || !isSynced) return;

        const ymap = ydoc.getMap<TLRecord>(TLDRAW_MAP_KEY);

        // Every write into the store goes through mergeRemoteChanges: it tags the
        // changes source:'remote', which both keeps them out of the local undo
        // stack and stops our own source:'user' listener from re-broadcasting them.
        const sink: RecordSink = {
            put: (records) => {
                editor.store.mergeRemoteChanges(() => { editor.store.put(records); });
            },
            remove: (ids) => {
                editor.store.mergeRemoteChanges(() => {
                    editor.store.remove(ids as TLRecord['id'][]);
                });
            },
        };

        // serialize() defaults to document scope, which is exactly what we sync.
        const localRecords = Object.values(editor.store.serialize('document')) as TLRecord[];
        ydoc.transact(() => { hydrate(sink, ymap, localRecords); }, YJS_ORIGIN);

        // Local -> remote. source:'user' excludes changes we applied above;
        // scope:'document' excludes the camera, which is per-client.
        const unlisten = editor.store.listen(
            (entry) => {
                // tldraw keys RecordsDiff by IdOf<TLRecord> — a union of branded
                // string types, which TypeScript will not assign to a plain
                // `string` index signature. The runtime shape is identical
                // (Object.values over id->record maps), so this cast is safe.
                const diff = entry.changes as unknown as StoreDiff;
                ydoc.transact(() => { writeDiffToYMap(ymap, diff); }, YJS_ORIGIN);
            },
            { source: 'user', scope: 'document' },
        );

        // Remote -> local, skipping our own echoes.
        const observer = (event: Y.YMapEvent<TLRecord>, transaction: Y.Transaction) => {
            if (transaction.origin === YJS_ORIGIN) return;
            applyYMapEvent(sink, ymap, event);
        };
        ymap.observe(observer);

        return () => {
            unlisten();
            ymap.unobserve(observer);
        };
    }, [editor, ydoc, isSynced]);
}
