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
}

// `enabled` gates the provider: it must not connect until join-room has
// registered the user (the server rejects non-members).
export function useCollaboration(roomId: string, userId: string | undefined, enabled: boolean): CollaborationState {
    const ydocRef = useRef<Y.Doc>(new Y.Doc());
    const providerRef = useRef<HocuspocusProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);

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
                onDisconnect: () => setIsConnected(false),
            });
            providerRef.current = provider;
        } else {
            setIsConnected(true);
        }

        return () => {
            provider?.destroy();
            providerRef.current = null;
            setIsConnected(false);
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
    };
}
