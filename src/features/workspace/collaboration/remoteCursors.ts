import * as Y from 'yjs';
import type { FileNode, RemoteCursor } from '../../../types';

type AwarenessUser = { id?: string; name?: string; color?: string };
type AwarenessCursor = { head?: unknown };
type AwarenessState = { user?: AwarenessUser; cursor?: AwarenessCursor; workspace?: { activeTab?: 'editor' | 'whiteboard' } };

function fileIds(nodes: FileNode[]): string[] {
    return nodes.flatMap((node) => node.type === 'file' ? [node.id] : fileIds(node.children ?? []));
}

/** Convert y-codemirror awareness positions into file/line coordinates used by Follow. */
export function resolveRemoteCursors(
    states: Map<number, unknown>,
    localClientId: number,
    ydoc: Y.Doc,
    files: FileNode[],
): RemoteCursor[] {
    const ids = fileIds(files);
    const textById = new Map(ids.map((id) => [id, ydoc.getText(`file:${id}`)]));
    const cursors: RemoteCursor[] = [];

    states.forEach((rawState, clientId) => {
        if (clientId === localClientId) return;
        const state = rawState as AwarenessState;
        if (!state.cursor?.head || !state.user?.id) return;

        try {
            const relative = Y.createRelativePositionFromJSON(state.cursor.head as Parameters<typeof Y.createRelativePositionFromJSON>[0]);
            const absolute = Y.createAbsolutePositionFromRelativePosition(relative, ydoc);
            if (!absolute) return;
            const match = [...textById.entries()].find(([, ytext]) => ytext === absolute.type);
            if (!match) return;

            const beforeCaret = match[1].toString().slice(0, absolute.index);
            const lines = beforeCaret.split('\n');
            cursors.push({
                userId: state.user.id,
                userName: state.user.name || 'Collaborator',
                color: state.user.color || '#8b67e8',
                fileId: match[0],
                position: { lineNumber: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 },
                activeTab: state.workspace?.activeTab,
            });
        } catch {
            // Awareness is ephemeral and may briefly reference a deleted Y.Text.
            // Ignore that stale frame; the next awareness update will reconcile it.
        }
    });

    return cursors;
}
