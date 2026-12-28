import { useEffect } from 'react';
import {
    getDefaultUserPresence,
    InstancePresenceRecordType,
    useEditor,
    type TLInstancePresence,
    type TLPresenceStateInfo,
} from '@tldraw/tldraw';
import type { Awareness } from 'y-protocols/awareness';

interface PresenceUser {
    id: string;
    name: string;
    color: string;
    avatar?: string;
}

type SharedAwarenessState = { tldraw?: TLPresenceStateInfo | null };

/** Bridges ephemeral Yjs awareness into tldraw's native collaborator presence. */
export function useTldrawPresence(awareness: Awareness | null, user: PresenceUser | null): void {
    const editor = useEditor();

    useEffect(() => {
        if (!awareness || !user) return;

        let frame: number | null = null;
        const remoteRecordIds = new Set<TLInstancePresence['id']>();

        const broadcast = () => {
            frame = null;
            const presence = getDefaultUserPresence(editor.store, user);
            if (!presence) return;
            awareness.setLocalStateField('tldraw', {
                ...presence,
                meta: { ...presence.meta, avatar: user.avatar ?? '' },
            });
        };

        const scheduleBroadcast = () => {
            if (frame !== null) return;
            frame = window.requestAnimationFrame(broadcast);
        };

        const reconcileRemotePresence = () => {
            const nextIds = new Set<TLInstancePresence['id']>();
            const records: TLInstancePresence[] = [];

            awareness.getStates().forEach((rawState, clientId) => {
                if (clientId === awareness.clientID) return;
                const shared = rawState as SharedAwarenessState;
                if (!shared.tldraw) return;

                const id = InstancePresenceRecordType.createId(`codecollab-${clientId}`);
                nextIds.add(id);
                records.push(InstancePresenceRecordType.create({ ...shared.tldraw, id }));
            });

            const removed = [...remoteRecordIds].filter((id) => !nextIds.has(id));
            editor.store.mergeRemoteChanges(() => {
                if (records.length > 0) editor.store.put(records);
                if (removed.length > 0) editor.store.remove(removed);
            });

            remoteRecordIds.clear();
            nextIds.forEach((id) => remoteRecordIds.add(id));
        };

        const unlisten = editor.store.listen(scheduleBroadcast, { source: 'user', scope: 'all' });
        awareness.on('change', reconcileRemotePresence);
        broadcast();
        reconcileRemotePresence();

        return () => {
            if (frame !== null) window.cancelAnimationFrame(frame);
            unlisten();
            awareness.off('change', reconcileRemotePresence);
            awareness.setLocalStateField('tldraw', null);
            if (remoteRecordIds.size > 0) {
                editor.store.mergeRemoteChanges(() => editor.store.remove([...remoteRecordIds]));
            }
        };
    }, [awareness, editor, user?.id, user?.name, user?.color, user?.avatar]);
}
