# Whiteboard Real-Time Sync Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make tldraw whiteboard drawings propagate live between participants in a collab room, persisting for the room's lifetime.

**Architecture:** Bind tldraw's record store to a `Y.Map` on the Y.Doc the room already uses for code. Local document-scoped changes are written into the map inside a tagged Yjs transaction; remote map events are applied back into the store via `mergeRemoteChanges`. The existing Hocuspocus server persists the whole doc to Redis — no server-side changes are needed for sync or persistence. Canvas cursors ride the existing Yjs awareness channel.

**Tech Stack:** tldraw v4.5.3 (`@tldraw/tldraw`, `@tldraw/store`, `@tldraw/tlschema`), Yjs 13, `@hocuspocus/provider` v3, `y-protocols/awareness`, React 19, Vitest 4.

**Spec:** `docs/superpowers/specs/2026-08-05-public-deployment-and-whiteboard-sync-design.md` (Part 1)

## Global Constraints

- **No new runtime dependencies.** `yjs`, `@tldraw/tldraw`, and `y-protocols` are already installed. Do not add `@tldraw/sync`.
- **Only `scope: 'document'` records sync.** Never sync `session` scope — it holds the camera, and syncing it drags every participant's viewport.
- **Never write to Redis directly for whiteboard state.** Persistence is a free side effect of Hocuspocus's existing `onStoreDocument`.
- **Images and file drops are out of scope and actively blocked** (Task 4). Drawing tools only.
- **Tests must run in Vitest's default `node` environment.** There is no jsdom setup in this repo and none is being added — this is why the binding logic is extracted into pure functions.
- **`WorkspaceLayout.tsx` has a `RULES-OF-HOOKS SENTINEL` comment** (around line 334). Never add a hook below that line. This plan adds no hooks to that file.
- **Stage gate:** every task ends with `npx tsc --noEmit` and `npm test` passing. Never carry a red state into the next task.
- **Commit each task, never push.** Work happens on the `feat/whiteboard-sync-and-deploy` branch. Push and merge to GitHub are the user's alone — never run `git push`.
- **Stage only the files your task lists.** The working tree carries ~49 unrelated uncommitted files from other in-flight work. Never run `git add -A` or `git add .` — stage each path explicitly, or you will sweep someone else's work into your commit.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `src/features/workspace/whiteboard/tldrawYjsBinding.ts` | **Create.** Pure, framework-free translation between tldraw diffs and a `Y.Map`. No React, no tldraw imports beyond types. This is where all the logic lives, so it can be tested without a DOM. |
| `src/features/workspace/whiteboard/__tests__/tldrawYjsBinding.test.ts` | **Create.** Unit tests driving the binding against two real `Y.Doc`s. |
| `src/features/workspace/whiteboard/useTldrawSync.ts` | **Create.** React hook: subscribes the live editor to the binding, manages hydration ordering and teardown. |
| `src/features/workspace/whiteboard/useTldrawPresence.ts` | **Create.** React hook: publishes/consumes canvas cursors over Yjs awareness. |
| `src/features/workspace/whiteboard/TldrawBoard.tsx` | **Modify.** Accept `ydoc`/`awareness`/`user`/`isSynced` props; render sync + presence components inside `<Tldraw>`. |
| `src/features/workspace/collaboration/useCollaboration.ts` | **Modify.** Expose `isSynced` (document sync complete), distinct from `isConnected` (socket open). |
| `src/features/workspace/WorkspaceLayout.tsx:832` | **Modify.** Pass the new props down. No new hooks. |
| `server/rooms.ts:408-425` | **Modify.** Delete orphaned legacy `whiteboard:draw` and `cursor:move-whiteboard` handlers. |
| `server/validation.ts:48,50` | **Modify.** Delete their now-unused schemas. |

---

## Task 1: Pure Yjs ↔ tldraw binding logic

**Files:**
- Create: `src/features/workspace/whiteboard/tldrawYjsBinding.ts`
- Test: `src/features/workspace/whiteboard/__tests__/tldrawYjsBinding.test.ts`

**Interfaces:**
- Consumes: nothing (first task).
- Produces:
  - `const TLDRAW_MAP_KEY = 'tldraw'`
  - `const YJS_ORIGIN = 'tldraw-binding'`
  - `interface RecordSink { put(records: TLRecord[]): void; remove(ids: string[]): void }`
  - `interface StoreDiff { added: { [id: string]: TLRecord }; updated: { [id: string]: [from: TLRecord, to: TLRecord] }; removed: { [id: string]: TLRecord } }`
  - `function writeDiffToYMap(ymap: Y.Map<TLRecord>, diff: StoreDiff): void`
  - `function applyYMapEvent(sink: RecordSink, ymap: Y.Map<TLRecord>, event: Y.YMapEvent<TLRecord>): void`
  - `function hydrate(sink: RecordSink, ymap: Y.Map<TLRecord>, localRecords: TLRecord[]): 'adopted-remote' | 'seeded-local'`

### Why these shapes

`StoreDiff` mirrors tldraw's `RecordsDiff` (verified in `@tldraw/store` — `added`/`removed` are id→record, `updated` is id→`[from, to]` tuple) but is declared locally so the tests can build one without importing tldraw's runtime.

`RecordSink` is the two-method slice of `editor.store` the binding needs. Narrowing it this way is what makes the logic testable in a `node` environment.

- [ ] **Step 1: Write the failing test file**

Create `src/features/workspace/whiteboard/__tests__/tldrawYjsBinding.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/features/workspace/whiteboard`

Expected: FAIL — `Cannot find module '../tldrawYjsBinding'`.

- [ ] **Step 3: Write the implementation**

Create `src/features/workspace/whiteboard/tldrawYjsBinding.ts`:

```ts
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
 * Empty map     → this client is first, its records seed the map.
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
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/features/workspace/whiteboard`

Expected: PASS, 11 tests.

If the convergence test fails because `Y.Doc` updates are asynchronous — they are not; Yjs applies updates synchronously within `applyUpdate` — re-read the `connect` helper before changing production code.

- [ ] **Step 5: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: no type errors; the full suite (previously 120 tests) plus the 11 new ones pass. Fix any failure before proceeding — do not carry red state forward.

- [ ] **Step 6: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report: number of tests passing, and confirmation that `tsc --noEmit` is clean.

---

## Task 2: Expose document-sync state and wire the sync hook

**Files:**
- Modify: `src/features/workspace/collaboration/useCollaboration.ts`
- Create: `src/features/workspace/whiteboard/useTldrawSync.ts`
- Modify: `src/features/workspace/whiteboard/TldrawBoard.tsx`
- Modify: `src/features/workspace/WorkspaceLayout.tsx:832`

**Interfaces:**
- Consumes from Task 1: `TLDRAW_MAP_KEY`, `YJS_ORIGIN`, `writeDiffToYMap(ymap, diff)`, `applyYMapEvent(sink, ymap, event)`, `hydrate(sink, ymap, localRecords)`, and the types `RecordSink` and `StoreDiff`.
- Produces:
  - `useCollaboration(...)` return type gains `isSynced: boolean`.
  - `function useTldrawSync(ydoc: Y.Doc | null, isSynced: boolean): void` — called inside `<Tldraw>`.
  - `TldrawBoard` props gain `ydoc?: Y.Doc | null`, `isSynced?: boolean`.

### Why `isSynced` is separate from `isConnected`

`useCollaboration` currently sets `isConnected` from the provider's `onConnect`, which fires when the **socket opens** — before the server has sent the document state. Hydrating on `isConnected` would let a late joiner see an empty map and seed over everyone's work. `HocuspocusProvider` exposes a separate `synced` getter and `onSynced` callback (verified in `@hocuspocus/provider` v3 typings); that is the correct signal.

- [ ] **Step 1: Add `isSynced` to `useCollaboration`**

In `src/features/workspace/collaboration/useCollaboration.ts`:

Extend the interface:

```ts
interface CollaborationState {
    ydoc: Y.Doc;
    provider: HocuspocusProvider | null;
    isConnected: boolean;
    // True once the server has sent the initial document state. Distinct from
    // isConnected (socket open): anything that must not act on an empty document
    // — like whiteboard hydration — has to wait for THIS flag, or a late joiner
    // will treat the not-yet-received document as genuinely empty.
    isSynced: boolean;
}
```

Add the state declaration next to `isConnected`:

```ts
    const [isSynced, setIsSynced] = useState(false);
```

Add `onSynced` to the provider options and reset the flag on disconnect:

```ts
            provider = new HocuspocusProvider({
                url: HOCUSPOCUS_URL,
                name: roomId,
                document: ydoc,
                token: async () => {
                    if (isClerkConfigured) return (await getAuthToken()) || '';
                    return `dev:${userId}`;
                },
                onConnect: () => setIsConnected(true),
                onSynced: () => setIsSynced(true),
                onDisconnect: () => { setIsConnected(false); setIsSynced(false); },
            });
            providerRef.current = provider;
        } else {
            // No provider: the local doc is trivially "synced" — nothing is coming
            // over a wire, so the whiteboard can hydrate from it immediately.
            setIsConnected(true);
            setIsSynced(true);
        }
```

Reset in the cleanup alongside `isConnected`:

```ts
        return () => {
            provider?.destroy();
            providerRef.current = null;
            setIsConnected(false);
            setIsSynced(false);
        };
```

And return it:

```ts
    return {
        ydoc: ydocRef.current,
        provider: providerRef.current,
        isConnected,
        isSynced,
    };
```

- [ ] **Step 2: Create the sync hook**

Create `src/features/workspace/whiteboard/useTldrawSync.ts`:

```ts
import { useEffect, useRef } from 'react';
import type * as Y from 'yjs';
import { useEditor } from '@tldraw/tldraw';
import type { Editor, TLRecord } from '@tldraw/tldraw';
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
```

- [ ] **Step 3: Wire it into TldrawBoard**

Rewrite `src/features/workspace/whiteboard/TldrawBoard.tsx`:

```tsx
import React, { useEffect } from 'react';
import { Tldraw, useEditor } from '@tldraw/tldraw';
import '@tldraw/tldraw/tldraw.css';
import type * as Y from 'yjs';
import { useTldrawSync } from './useTldrawSync';

interface TldrawBoardProps {
    isDarkMode: boolean;
    // Optional so a board can still render standalone (playground, tests).
    ydoc?: Y.Doc | null;
    isSynced?: boolean;
}

const TldrawBoard: React.FC<TldrawBoardProps> = ({ isDarkMode, ydoc = null, isSynced = false }) => {
    return (
        <div className="h-full w-full relative overflow-hidden" style={{ position: 'relative' }}>
            <Tldraw options={{ maxPages: 1 }}>
                <SetDarkMode isDarkMode={isDarkMode} />
                <SyncBridge ydoc={ydoc} isSynced={isSynced} />
            </Tldraw>
        </div>
    );
};

function SetDarkMode({ isDarkMode }: { isDarkMode: boolean }) {
    const editor = useEditor();

    useEffect(() => {
        editor.user.updateUserPreferences({ colorScheme: isDarkMode ? 'dark' : 'light' });
    }, [editor, isDarkMode]);

    return null;
}

/** Rendered inside <Tldraw> so the sync hook can reach the editor context. */
function SyncBridge({ ydoc, isSynced }: { ydoc: Y.Doc | null; isSynced: boolean }) {
    useTldrawSync(ydoc, isSynced);
    return null;
}

export default TldrawBoard;
```

- [ ] **Step 4: Pass the props from WorkspaceLayout**

In `src/features/workspace/WorkspaceLayout.tsx`, change the destructuring at line 127 to pull in the new flag:

```tsx
    const { ydoc, provider, isSynced } = useCollaboration(roomId, user?.id, collabReady);
```

Then change line 832 from:

```tsx
                            <TldrawBoard isDarkMode={theme !== 'Snow White'} />
```

to:

```tsx
                            <TldrawBoard isDarkMode={theme !== 'Snow White'} ydoc={ydoc} isSynced={isSynced} />
```

This adds no hooks — the `RULES-OF-HOOKS SENTINEL` at ~line 334 is unaffected.

- [ ] **Step 5: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: clean typecheck, all tests pass.

- [ ] **Step 6: Manual two-browser verification**

Start the stack: `npm run stack:up` then `npm run dev:all`.

1. Open <http://localhost:3000>, create a **Collab** room, copy the invite link.
2. Open the link in a **separate browser profile or incognito window** (a second tab in the same window shares the dev identity in `localStorage` and will register as the same person).
3. Switch both to the whiteboard tab.
4. Draw with the pencil in window A → **it appears in window B within a moment.** Draw in B → appears in A.
5. Delete a shape in A → it disappears in B.
6. Pan/zoom in A → **B's viewport must NOT move.** If it does, the `scope: 'document'` filter is wrong.
7. Switch A to the editor tab and back → the drawing is still there.
8. Reload A → the drawing is still there.
9. **Late joiner:** with a drawing on the board, open a third window and join. It must show the existing drawing, and the drawing must NOT vanish from A and B.

Step 9 is the one that catches a broken hydration gate. If the board clears when someone joins, `isSynced` is being reported too early — do not "fix" it by adding a delay.

- [ ] **Step 7: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report which of steps 4–9 passed, with the failure symptom for any that did not.

---

## Task 3: Live cursors over Yjs awareness

**Files:**
- Create: `src/features/workspace/whiteboard/useTldrawPresence.ts`
- Modify: `src/features/workspace/whiteboard/TldrawBoard.tsx`
- Modify: `src/features/workspace/WorkspaceLayout.tsx:832`

**Interfaces:**
- Consumes from Task 2: `TldrawBoard` props, the `SyncBridge` pattern of rendering a null component inside `<Tldraw>`.
- Produces: `function useTldrawPresence(awareness: Awareness | null, user: { id: string; name: string; color: string } | null): void`

### How this reuses the editor's colors

`WorkspaceLayout.tsx:332` already publishes `{ name, color, colorLight }` on the awareness field `user` for the code editor's remote carets. This task publishes canvas presence on a **separate** field (`tldrawPresence`) on the same awareness instance, and reads peers' colors from their existing `user` field. Result: a participant's canvas cursor is the same color as their code caret, with no second color-assignment path.

- [ ] **Step 1: Create the presence hook**

Create `src/features/workspace/whiteboard/useTldrawPresence.ts`:

```ts
import { useEffect } from 'react';
import { useEditor } from '@tldraw/tldraw';
import { InstancePresenceRecordType, type TLInstancePresence } from '@tldraw/tldraw';
import type { Awareness } from 'y-protocols/awareness';

/** Awareness field carrying this client's canvas pointer state. */
const PRESENCE_FIELD = 'tldrawPresence';

interface PresenceUser {
    id: string;
    name: string;
    color: string;
}

/** What we put on the wire — small and flat, broadcast on every pointer move. */
interface WirePresence {
    userId: string;
    userName: string;
    color: string;
    cursorX: number;
    cursorY: number;
    currentPageId: string;
}

/**
 * Publishes this client's canvas cursor onto Yjs awareness and renders peers'
 * cursors as tldraw presence records.
 *
 * Must be called from a component rendered INSIDE <Tldraw>.
 *
 * Presence records are `session`-scoped in tldraw, so they are never picked up by
 * the document-scoped sync in useTldrawSync and never persisted to Redis.
 */
export function useTldrawPresence(awareness: Awareness | null, user: PresenceUser | null): void {
    const editor = useEditor();

    useEffect(() => {
        if (!editor || !awareness || !user) return;

        // --- Publish our own cursor -------------------------------------------
        const publish = () => {
            const { x, y } = editor.inputs.currentPagePoint;
            const wire: WirePresence = {
                userId: user.id,
                userName: user.name,
                color: user.color,
                cursorX: x,
                cursorY: y,
                currentPageId: editor.getCurrentPageId(),
            };
            awareness.setLocalStateField(PRESENCE_FIELD, wire);
        };

        // Pointer moves are the only thing that meaningfully changes the cursor.
        const container = editor.getContainer();
        container.addEventListener('pointermove', publish);

        // --- Render peers' cursors --------------------------------------------
        // Presence record ids must be stable per peer, so a moving cursor updates
        // one record instead of accumulating a trail of them.
        const presenceIdFor = (clientId: number) =>
            InstancePresenceRecordType.createId(`peer-${clientId}`);

        const onAwarenessChange = () => {
            const toPut: TLInstancePresence[] = [];
            const toRemove: TLInstancePresence['id'][] = [];

            awareness.getStates().forEach((state, clientId) => {
                if (clientId === awareness.clientID) return; // ourselves
                const wire = state?.[PRESENCE_FIELD] as WirePresence | undefined;
                if (!wire) {
                    toRemove.push(presenceIdFor(clientId));
                    return;
                }
                toPut.push(
                    InstancePresenceRecordType.create({
                        id: presenceIdFor(clientId),
                        currentPageId: editor.getCurrentPageId(),
                        userId: wire.userId,
                        userName: wire.userName,
                        color: wire.color,
                        cursor: { x: wire.cursorX, y: wire.cursorY, type: 'default', rotation: 0 },
                    }),
                );
            });

            // Peers who left awareness entirely.
            const liveIds = new Set([...awareness.getStates().keys()].map(presenceIdFor));
            for (const record of editor.store.allRecords()) {
                if (record.typeName !== 'instance_presence') continue;
                if (!liveIds.has(record.id)) toRemove.push(record.id);
            }

            editor.store.mergeRemoteChanges(() => {
                if (toPut.length > 0) editor.store.put(toPut);
                if (toRemove.length > 0) editor.store.remove(toRemove);
            });
        };

        awareness.on('change', onAwarenessChange);
        onAwarenessChange(); // paint peers already present

        return () => {
            container.removeEventListener('pointermove', publish);
            awareness.off('change', onAwarenessChange);
            awareness.setLocalStateField(PRESENCE_FIELD, null);
        };
    }, [editor, awareness, user]);
}
```

- [ ] **Step 2: Render it inside `<Tldraw>`**

In `src/features/workspace/whiteboard/TldrawBoard.tsx`, extend the props and add a second bridge component:

```tsx
interface TldrawBoardProps {
    isDarkMode: boolean;
    ydoc?: Y.Doc | null;
    isSynced?: boolean;
    awareness?: Awareness | null;
    user?: { id: string; name: string; color: string } | null;
}
```

Add the imports:

```tsx
import type { Awareness } from 'y-protocols/awareness';
import { useTldrawPresence } from './useTldrawPresence';
```

Update the component signature and body:

```tsx
const TldrawBoard: React.FC<TldrawBoardProps> = ({
    isDarkMode,
    ydoc = null,
    isSynced = false,
    awareness = null,
    user = null,
}) => {
    return (
        <div className="h-full w-full relative overflow-hidden" style={{ position: 'relative' }}>
            <Tldraw options={{ maxPages: 1 }}>
                <SetDarkMode isDarkMode={isDarkMode} />
                <SyncBridge ydoc={ydoc} isSynced={isSynced} />
                <PresenceBridge awareness={awareness} user={user} />
            </Tldraw>
        </div>
    );
};
```

And add the bridge alongside `SyncBridge`:

```tsx
/** Rendered inside <Tldraw> so the presence hook can reach the editor context. */
function PresenceBridge({
    awareness,
    user,
}: {
    awareness: Awareness | null;
    user: { id: string; name: string; color: string } | null;
}) {
    useTldrawPresence(awareness, user);
    return null;
}
```

- [ ] **Step 3: Pass awareness and user from WorkspaceLayout**

In `src/features/workspace/WorkspaceLayout.tsx`, change line 832's element to:

```tsx
                            <TldrawBoard
                                isDarkMode={theme !== 'Snow White'}
                                ydoc={ydoc}
                                isSynced={isSynced}
                                awareness={provider?.awareness ?? null}
                                user={user ? { id: user.id, name: user.name, color: myColor ?? '#8b5cf6' } : null}
                            />
```

The `myColor ?? '#8b5cf6'` fallback matches the identical fallback used for the code editor's awareness identity at line 331, so both surfaces degrade the same way when no host color has been assigned.

- [ ] **Step 4: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: clean typecheck, all tests pass.

If `InstancePresenceRecordType` or `TLInstancePresence` is not exported from `@tldraw/tldraw`, import them from `@tldraw/tlschema` instead — that is the package where they are defined, and `@tldraw/tlschema` is already present as a transitive dependency.

- [ ] **Step 5: Manual verification**

With two browser profiles in one collab room, both on the whiteboard tab:

1. Move the mouse over the canvas in A → **a labeled cursor moves in B**, showing A's display name.
2. The cursor color matches that participant's color in the participants panel and their code-editor caret.
3. Close window A → its cursor disappears from B (does not freeze on screen).
4. Reopen and rejoin → the cursor comes back.
5. Move the mouse rapidly for ~10 seconds → no accumulating trail of stale cursors, exactly one cursor per peer.

Step 5 catches a non-stable presence record id.

- [ ] **Step 6: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report results of steps 1–5.

---

## Task 4: Block image and file drops

**Files:**
- Modify: `src/features/workspace/whiteboard/TldrawBoard.tsx`

**Interfaces:**
- Consumes from Task 2/3: the bridge-component pattern.
- Produces: nothing consumed by later tasks.

### Why this is required, not cosmetic

tldraw embeds dropped images as data URLs inside the document. Hocuspocus re-serializes the **entire** Y.Doc to base64 and writes it to Redis every 2 seconds (`server/collab.ts:61`). A single pasted screenshot would turn every subsequent save into a multi-megabyte write and degrade sync for everyone in the room. The requirement is freehand drawing only, so ingestion is closed off rather than left to chance.

- [ ] **Step 1: Add the handler bridge**

In `src/features/workspace/whiteboard/TldrawBoard.tsx`, add a third bridge component:

```tsx
/**
 * Rejects file/image drops. tldraw would inline them as data URLs, and the whole
 * Y.Doc is re-serialized into Redis every 2s — one screenshot makes every save
 * multi-megabyte. Drawing tools are unaffected.
 */
function BlockFileDrops() {
    const editor = useEditor();

    useEffect(() => {
        if (!editor) return;
        editor.registerExternalContentHandler('files', () => {
            // Intentionally a no-op: swallow the drop rather than embedding it.
        });
    }, [editor]);

    return null;
}
```

Render it alongside the others:

```tsx
                <SetDarkMode isDarkMode={isDarkMode} />
                <SyncBridge ydoc={ydoc} isSynced={isSynced} />
                <PresenceBridge awareness={awareness} user={user} />
                <BlockFileDrops />
```

- [ ] **Step 2: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: clean typecheck, all tests pass.

- [ ] **Step 3: Manual verification**

1. Drag a PNG onto the canvas → nothing is added, no error overlay, the board stays usable.
2. Draw a pencil stroke immediately afterward → it works and still syncs to the other window.
3. Copy/paste an image from the clipboard onto the canvas → nothing is added.

- [ ] **Step 4: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report results of steps 1–3.

---

## Task 5: Remove the orphaned legacy whiteboard handlers

**Files:**
- Modify: `server/rooms.ts` (delete lines 408–415 and 422–425)
- Modify: `server/validation.ts` (delete lines 48 and 50)

**Interfaces:**
- Consumes: nothing.
- Produces: nothing. Pure deletion.

### What these are

Server-side remnants of the legacy `src/features/workspace/components/Whiteboard.tsx`, which was deleted in the MVP rework. Verified: nothing under `src/` emits or listens to `whiteboard:draw`, `whiteboard:update`, `cursor:move-whiteboard`, or `cursor:whiteboard`. No test references them.

`whiteboard:draw` persists elements to a `'whiteboard'` field on `room:<id>:state` — the same Redis hash the Yjs document now lives in under `ydoc`. Leaving it creates a second, competing whiteboard storage location that nothing reads.

- [ ] **Step 1: Confirm they are still orphans**

Run:

```bash
grep -rn "whiteboard:draw\|whiteboard:update\|cursor:move-whiteboard\|cursor:whiteboard" src/ server/ --include=*.ts --include=*.tsx
```

Expected: matches **only** in `server/rooms.ts` and `server/validation.ts`. If anything under `src/` matches, stop and report — the assumption behind this task is wrong.

- [ ] **Step 2: Delete the handlers**

In `server/rooms.ts`, delete this entire block:

```ts
    socket.on('whiteboard:draw', withValidation('whiteboard:draw', schemas['whiteboard:draw'], async ({ roomId, elements }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('whiteboard:update', { elements });
        try {
            await store.hSet(`room:${roomId}:state`, 'whiteboard', JSON.stringify(elements));
            await touchRoom(roomId);
        } catch (err) { log.error({ err, roomId }, 'whiteboard persist failed'); }
    }));
```

And this one:

```ts
    socket.on('cursor:move-whiteboard', withValidation('cursor:move-whiteboard', schemas['cursor:move-whiteboard'], ({ roomId, cursor }) => {
        if (!isMember(roomId)) return;
        socket.to(roomId).emit('cursor:whiteboard', cursor);
    }));
```

- [ ] **Step 3: Delete the schemas**

In `server/validation.ts`, delete these two lines:

```ts
    'whiteboard:draw': z.object({ roomId, elements: z.array(z.unknown()).max(5000) }),
```

```ts
    'cursor:move-whiteboard': z.object({ roomId, cursor: z.object({}).passthrough() }),
```

- [ ] **Step 4: Stage gate**

Run: `npx tsc --noEmit && npm test`

Expected: clean typecheck, all tests pass. TypeScript will catch any remaining reference to a deleted schema key, since `schemas` is indexed by literal name.

- [ ] **Step 5: Verify and report**

Commit the files this task lists (explicit paths only), never push. Report the typecheck and test results.

---

## Task 6: Full end-to-end verification

**Files:** none — verification only.

- [ ] **Step 1: Fresh stack**

```bash
npm run stack:up
npm run dev:all
```

- [ ] **Step 2: Run the whole checklist**

Two browser profiles, one collab room, both on the whiteboard tab:

- [ ] Drawing in A appears live in B, and vice versa.
- [ ] Deleting a shape in A removes it in B.
- [ ] Panning/zooming in A does not move B's viewport.
- [ ] Cursors show peer names in the correct per-participant colors.
- [ ] A peer closing the window removes their cursor.
- [ ] Switching to the editor tab and back preserves the drawing.
- [ ] A reload preserves the drawing.
- [ ] A third participant joining sees the existing drawing and does not clear it.
- [ ] Dragging an image onto the canvas does nothing and does not break the board.
- [ ] Code editing still syncs — confirming the whiteboard Y.Map did not disturb the `file:*` Y.Texts.
- [ ] Run Code still executes the code visible in the editor.

- [ ] **Step 3: Room-lifetime persistence**

- [ ] With a drawing present, stop the server (Ctrl+C) and restart `npm run dev:all` with nobody connected. Rejoin → **the drawing is still there.**
- [ ] Inspect storage: `docker exec codecollab-redis redis-cli HKEYS "room:<roomId>:state"` → shows `ydoc` (and `files`), and **no** `whiteboard` field.
- [ ] Host ends the room. Then `docker exec codecollab-redis redis-cli HGETALL "room:<roomId>:state"` → **empty.** The drawing is gone with the room, as specified.

- [ ] **Step 4: Final gate**

Run: `npx tsc --noEmit && npm test`

- [ ] **Step 5: Report**

Commit the files this task lists (explicit paths only), never push. Report the full checklist with pass/fail per line, and paste the two `redis-cli` outputs as evidence for the persistence claims.
