import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { HOCUSPOCUS_URL, isHocuspocusConfigured } from '../../../lib/hocuspocus';
import { getAuthToken } from '../../auth/tokenBridge';
import { isClerkConfigured } from '../../../lib/clerk';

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

// `enabled` gates the provider: it must not connect until join-room has
// registered the user (the server rejects non-members).
export function useCollaboration(roomId: string, userId: string | undefined, enabled: boolean): CollaborationState {
    const ydocRef = useRef<Y.Doc>(new Y.Doc());
    const providerRef = useRef<HocuspocusProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [isSynced, setIsSynced] = useState(false);

    useEffect(() => {
        if (!enabled || !userId) return;
        const ydoc = ydocRef.current;
        let provider: HocuspocusProvider | null = null;

        if (isHocuspocusConfigured && HOCUSPOCUS_URL) {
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

        return () => {
            provider?.destroy();
            providerRef.current = null;
            setIsConnected(false);
            setIsSynced(false);
        };
    }, [roomId, userId, enabled]);

    // Destroy the doc only on unmount/room change — not when `enabled` flips.
    useEffect(() => {
        return () => {
            ydocRef.current.destroy();
            ydocRef.current = new Y.Doc();
        };
    }, [roomId]);

    return {
        ydoc: ydocRef.current,
        provider: providerRef.current,
        isConnected,
        isSynced,
    };
}
