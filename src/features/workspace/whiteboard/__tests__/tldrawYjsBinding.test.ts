import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import {
    TLDRAW_MAP_KEY,
    YJS_ORIGIN,
    writeDiffToYMap,
    applyYMapEvent,
    hydrate,
    type RecordSink,
    type StoreDiff,
} from '../tldrawYjsBinding';

// A TLRecord stand-in. The binding never inspects record internals — it only
// moves whole objects keyed by `id` — so a minimal shape exercises it fully.
const shape = (id: string, x = 0) => ({ id, typeName: 'shape', x }) as any;

const emptyDiff = (): StoreDiff => ({ added: {}, updated: {}, removed: {} });

/** Records every call so tests can assert what reached the store. */
function fakeSink() {
    const puts: any[][] = [];
    const removes: string[][] = [];
    const sink: RecordSink = {
        put: (records) => { puts.push(records); },
        remove: (ids) => { removes.push(ids); },
    };
    return { sink, puts, removes, putIds: () => puts.flat().map((r) => r.id) };
}

/**
 * Wire two docs so each one's updates reach the other, the way a real provider
 * would. The 'remote' origin tag stops the relay from echoing infinitely.
 */
function connect(a: Y.Doc, b: Y.Doc) {
    a.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') Y.applyUpdate(b, u, 'remote');
    });
    b.on('update', (u: Uint8Array, origin: unknown) => {
        if (origin !== 'remote') Y.applyUpdate(a, u, 'remote');
    });
}

/** Attach the binding's observer to a doc's map, feeding a fake sink. */
function observe(doc: Y.Doc) {
    const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
    const { sink, puts, removes, putIds } = fakeSink();
    ymap.observe((event) => { applyYMapEvent(sink, ymap, event); });
    return { ymap, puts, removes, putIds };
}

describe('writeDiffToYMap', () => {
    it('writes added records into the map', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        const diff = emptyDiff();
        diff.added['shape:a'] = shape('shape:a');

        writeDiffToYMap(ymap, diff);

        expect(ymap.get('shape:a')).toMatchObject({ id: 'shape:a' });
    });

    it('writes the "to" side of an update, not the "from" side', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        const diff = emptyDiff();
        diff.updated['shape:a'] = [shape('shape:a', 0), shape('shape:a', 99)];

        writeDiffToYMap(ymap, diff);

        expect(ymap.get('shape:a').x).toBe(99);
    });

    it('deletes removed records from the map', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        ymap.set('shape:a', shape('shape:a'));
        const diff = emptyDiff();
        diff.removed['shape:a'] = shape('shape:a');

        writeDiffToYMap(ymap, diff);

        expect(ymap.has('shape:a')).toBe(false);
    });
});

describe('two-document convergence', () => {
    it('propagates a shape created on A to B', () => {
        const docA = new Y.Doc();
        const docB = new Y.Doc();
        connect(docA, docB);
        const a = observe(docA);
        const b = observe(docB);

        const diff = emptyDiff();
        diff.added['shape:a'] = shape('shape:a');
        docA.transact(() => writeDiffToYMap(a.ymap, diff), YJS_ORIGIN);

        expect(b.putIds()).toContain('shape:a');
        expect(b.ymap.get('shape:a')).toMatchObject({ id: 'shape:a' });
    });

    it('propagates a deletion on A to B', () => {
        const docA = new Y.Doc();
        const docB = new Y.Doc();
        connect(docA, docB);
        const a = observe(docA);
        const b = observe(docB);

        const add = emptyDiff();
        add.added['shape:a'] = shape('shape:a');
        docA.transact(() => writeDiffToYMap(a.ymap, add), YJS_ORIGIN);

        const del = emptyDiff();
        del.removed['shape:a'] = shape('shape:a');
        docA.transact(() => writeDiffToYMap(a.ymap, del), YJS_ORIGIN);

        expect(b.removes.flat()).toContain('shape:a');
        expect(b.ymap.has('shape:a')).toBe(false);
    });

    it('keeps both shapes when A and B each draw a different one', () => {
        const docA = new Y.Doc();
        const docB = new Y.Doc();
        connect(docA, docB);
        const a = observe(docA);
        const b = observe(docB);

        const fromA = emptyDiff();
        fromA.added['shape:a'] = shape('shape:a');
        const fromB = emptyDiff();
        fromB.added['shape:b'] = shape('shape:b');

        docA.transact(() => writeDiffToYMap(a.ymap, fromA), YJS_ORIGIN);
        docB.transact(() => writeDiffToYMap(b.ymap, fromB), YJS_ORIGIN);

        expect([...a.ymap.keys()].sort()).toEqual(['shape:a', 'shape:b']);
        expect([...b.ymap.keys()].sort()).toEqual(['shape:a', 'shape:b']);
    });

    it('converges to one value when A and B edit the same shape', () => {
        const docA = new Y.Doc();
        const docB = new Y.Doc();
        connect(docA, docB);
        const a = observe(docA);
        const b = observe(docB);

        const fromA = emptyDiff();
        fromA.updated['shape:x'] = [shape('shape:x', 0), shape('shape:x', 1)];
        const fromB = emptyDiff();
        fromB.updated['shape:x'] = [shape('shape:x', 0), shape('shape:x', 2)];

        docA.transact(() => writeDiffToYMap(a.ymap, fromA), YJS_ORIGIN);
        docB.transact(() => writeDiffToYMap(b.ymap, fromB), YJS_ORIGIN);

        expect(a.ymap.get('shape:x')).toEqual(b.ymap.get('shape:x'));
    });
});

describe('hydrate', () => {
    it('adopts remote records and does NOT seed when the map is populated', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        ymap.set('shape:existing', shape('shape:existing'));
        const { sink, putIds } = fakeSink();

        // A late joiner whose own board is empty.
        const result = hydrate(sink, ymap, []);

        expect(result).toBe('adopted-remote');
        expect(putIds()).toEqual(['shape:existing']);
        expect(ymap.size).toBe(1);
    });

    it('does not overwrite remote records that share an id with a local one', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        ymap.set('shape:shared', shape('shape:shared', 42)); // remote version
        const { sink } = fakeSink();

        hydrate(sink, ymap, [shape('shape:shared', 7)]); // stale local version

        expect(ymap.get('shape:shared').x).toBe(42);
    });

    it('contributes local-only records so pre-sync drawing is not orphaned', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        ymap.set('shape:existing', shape('shape:existing'));
        const { sink, putIds } = fakeSink();

        // 'shape:drawn' stands for a stroke made during the pre-sync window.
        hydrate(sink, ymap, [shape('shape:drawn')]);

        expect(ymap.has('shape:existing')).toBe(true);
        expect(ymap.has('shape:drawn')).toBe(true); // reaches other clients
        expect(putIds()).toEqual(['shape:existing']); // and is not re-put locally
    });

    it('seeds local records when the map is empty', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        const { sink, puts } = fakeSink();

        const result = hydrate(sink, ymap, [shape('shape:local')]);

        expect(result).toBe('seeded-local');
        expect(ymap.has('shape:local')).toBe(true);
        expect(puts).toHaveLength(0); // nothing remote to pull in
    });
});

describe('echo suppression', () => {
    it('tags its own writes with YJS_ORIGIN so the observer can skip them', () => {
        const doc = new Y.Doc();
        const ymap = doc.getMap<any>(TLDRAW_MAP_KEY);
        const origins: unknown[] = [];
        ymap.observe((_event, transaction) => { origins.push(transaction.origin); });

        const diff = emptyDiff();
        diff.added['shape:a'] = shape('shape:a');
        doc.transact(() => writeDiffToYMap(ymap, diff), YJS_ORIGIN);

        expect(origins).toEqual([YJS_ORIGIN]);
    });
});
