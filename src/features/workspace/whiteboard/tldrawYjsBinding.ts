import type * as Y from 'yjs';
import type { TLRecord } from '@tldraw/tldraw';

/** Key of the Y.Map holding whiteboard records, alongside the editor's `file:*` Y.Texts. */
export const TLDRAW_MAP_KEY = 'tldraw';

/**
 * Transaction origin tag for writes this binding makes. The Y.Map observer skips
 * transactions carrying it, so a local change never bounces back into the store
 * as a "remote" change.
 */
export const YJS_ORIGIN = 'tldraw-binding';

/** The slice of tldraw's store the binding needs. Narrow on purpose: keeps the logic testable. */
export interface RecordSink {
    put(records: TLRecord[]): void;
    remove(ids: string[]): void;
}

/**
 * Mirrors tldraw's `RecordsDiff`, declared locally so tests need no tldraw runtime.
 *
 * Keys are plain `string` on purpose. tldraw keys its diffs by `IdOf<TLRecord>`,
 * a union of *branded* string types, and a `Record<BrandedUnion, V>` is not
 * assignable to a `string` index signature. Plain strings keep the tests
 * readable; the one cast this costs is documented at the call site in
 * `useTldrawSync.ts`.
 */
export interface StoreDiff {
    added: { [id: string]: TLRecord };
    updated: { [id: string]: [from: TLRecord, to: TLRecord] };
    removed: { [id: string]: TLRecord };
}

/**
 * Apply a tldraw diff to the shared map. Call inside
 * `ydoc.transact(fn, YJS_ORIGIN)` so the write is echo-suppressed and lands as
 * a single update rather than one per record.
 */
export function writeDiffToYMap(ymap: Y.Map<TLRecord>, diff: StoreDiff): void {
    for (const record of Object.values(diff.added)) {
        ymap.set(record.id, record);
    }
    for (const [, to] of Object.values(diff.updated)) {
        ymap.set(to.id, to);
    }
    for (const id of Object.keys(diff.removed)) {
        ymap.delete(id);
    }
}

/**
 * Apply one Y.Map change event to the store. Records are stored as whole plain
 * objects, so every non-delete change is a full replacement — `put` handles both
 * the add and update cases.
 *
 * Callers must skip events whose `transaction.origin === YJS_ORIGIN`.
 */
export function applyYMapEvent(
    sink: RecordSink,
    ymap: Y.Map<TLRecord>,
    event: Y.YMapEvent<TLRecord>,
): void {
    const toPut: TLRecord[] = [];
    const toRemove: string[] = [];

    event.changes.keys.forEach((change, key) => {
        if (change.action === 'delete') {
            toRemove.push(key);
            return;
        }
        const record = ymap.get(key);
        if (record) toPut.push(record);
    });

    if (toPut.length > 0) sink.put(toPut);
    if (toRemove.length > 0) sink.remove(toRemove);
}

/**
 * Reconcile a freshly-mounted board with the shared map.
 *
 * MUST be called only after the provider reports the document synced. Calling it
 * early makes a late joiner look like the first client, and its empty board would
 * be seeded over everyone else's drawing.
 *
 * Populated map → the two sides are merged: remote records win on id collisions,
 *                 and local records absent from the map are contributed to it.
 *                 The contribution matters because the change listener only
 *                 attaches AFTER hydration — anything drawn during the pre-sync
 *                 window would otherwise live in this client's store alone,
 *                 visible to nobody else, forever. tldraw's default document and
 *                 page records are already in a populated map, so the `has` guard
 *                 keeps local defaults from overwriting remote ones.
 * Empty map      → this client is first, its records seed the map.
 */
export function hydrate(
    sink: RecordSink,
    ymap: Y.Map<TLRecord>,
    localRecords: TLRecord[],
): 'adopted-remote' | 'seeded-local' {
    if (ymap.size > 0) {
        sink.put([...ymap.values()]);
        for (const record of localRecords) {
            if (!ymap.has(record.id)) ymap.set(record.id, record);
        }
        return 'adopted-remote';
    }
    for (const record of localRecords) {
        ymap.set(record.id, record);
    }
    return 'seeded-local';
}
