import { useEffect, useRef } from 'react';
import type * as Y from 'yjs';
import { useEditor } from '@tldraw/tldraw';
import type { TLRecord, Editor } from '@tldraw/tldraw';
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
 * Every write into the tldraw store goes through mergeRemoteChanges: it tags the
 * changes source:'remote', which both keeps them out of the local undo stack and
 * stops our own source:'user' listener from re-broadcasting them.
 */
function createSink(editor: Editor): RecordSink {
    return {
        put: (records) => {
            editor.store.mergeRemoteChanges(() => { editor.store.put(records); });
        },
        remove: (ids) => {
            editor.store.mergeRemoteChanges(() => {
                editor.store.remove(ids as TLRecord['id'][]);
            });
        },
    };
}

/**
 * Binds the tldraw editor in scope to a Y.Map on `ydoc`.
 *
 * Must be called from a component rendered INSIDE <Tldraw>, because it reads the
 * editor from tldraw's context.
 *
 * Two effects with deliberately different lifetimes:
 *
 *   A. The bridge (listener + observer) attaches at mount and stays up for as long
 *      as the editor and doc live — it is NOT gated on `isSynced`. Tearing it down
 *      on a disconnect would silently drop everything drawn during the outage:
 *      nothing would reach the Y.Map, and the reconnect hydration would then write
 *      the stale remote state back over those local edits. Keeping it attached lets
 *      offline edits accumulate in the Y.Doc, which is exactly what Yjs is for —
 *      it reconciles them on reconnect.
 *
 *   B. Hydration runs once per document, and only after `isSynced`. That gate is
 *      the late-joiner protection: deciding "the map is empty" before the server
 *      has sent its state would seed an empty board over everyone else's drawing.
 *      Keeping the bridge attached before sync is safe because a freshly mounted
 *      store emits no source:'user' changes — there is nothing to clobber with.
 *
 * In a playground room (no provider) `isSynced` is true immediately, so the board
 * hydrates from the local doc and works offline.
 */
export function useTldrawSync(ydoc: Y.Doc | null, isSynced: boolean): void {
    const editor = useEditor();

    // Effect A — the bridge. Note the deps: no `isSynced`.
    useEffect(() => {
        if (!editor || !ydoc) return;

        const ymap = ydoc.getMap<TLRecord>(TLDRAW_MAP_KEY);
        const sink = createSink(editor);

        // Local -> remote. source:'user' excludes changes we applied through the
        // sink; scope:'document' excludes the camera, which is per-client.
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
    }, [editor, ydoc]);

    // Effect B — one-time hydration, gated on sync.
    // The ref holds the doc we last hydrated for, so a reconnect (isSynced
    // false -> true again) does not re-run hydration and re-put stale records.
    const hydratedForRef = useRef<Y.Doc | null>(null);

    useEffect(() => {
        if (!editor || !ydoc || !isSynced) return;
        if (hydratedForRef.current === ydoc) return;

        const ymap = ydoc.getMap<TLRecord>(TLDRAW_MAP_KEY);
        // serialize() defaults to document scope, which is exactly what we sync.
        const localRecords = Object.values(editor.store.serialize('document')) as TLRecord[];
        ydoc.transact(() => { hydrate(createSink(editor), ymap, localRecords); }, YJS_ORIGIN);

        hydratedForRef.current = ydoc;
    }, [editor, ydoc, isSynced]);
}
