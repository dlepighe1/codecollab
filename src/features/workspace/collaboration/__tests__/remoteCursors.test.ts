import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { resolveRemoteCursors } from '../remoteCursors';

describe('resolveRemoteCursors', () => {
    it('resolves a late collaborator cursor to the authoritative file and line', () => {
        const ydoc = new Y.Doc();
        const ytext = ydoc.getText('file:main');
        ytext.insert(0, 'first line\nshared room state');
        const head = Y.createRelativePositionFromTypeIndex(ytext, 16);
        const states = new Map<number, unknown>([
            [ydoc.clientID, { user: { id: 'host' } }],
            [42, {
                user: { id: 'guest', name: 'Grace', color: '#2563eb' },
                cursor: { head },
                workspace: { activeTab: 'editor' },
            }],
        ]);

        expect(resolveRemoteCursors(states, ydoc.clientID, ydoc, [
            { id: 'main', name: 'main.js', type: 'file' },
        ])).toEqual([{
            userId: 'guest',
            userName: 'Grace',
            color: '#2563eb',
            fileId: 'main',
            position: { lineNumber: 2, column: 6 },
            activeTab: 'editor',
        }]);
    });

    it('ignores stale cursor references for files no longer in the room tree', () => {
        const ydoc = new Y.Doc();
        const deleted = ydoc.getText('file:deleted');
        deleted.insert(0, 'gone');
        const states = new Map<number, unknown>([[42, {
            user: { id: 'guest' },
            cursor: { head: Y.createRelativePositionFromTypeIndex(deleted, 2) },
        }]]);

        expect(resolveRemoteCursors(states, ydoc.clientID, ydoc, [])).toEqual([]);
    });
});
