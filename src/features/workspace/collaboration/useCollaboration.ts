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
    // Sticky for the lifetime of this room/document. A reconnect may temporarily
    // make isSynced false, but it must not hide an already-hydrated editor or
    // discard offline edits.
    hasSynced: boolean;
    syncError: string | null;
    hasPendingChanges: boolean;
}

// `enabled` gates the provider: it must not connect until join-room has
// registered the user (the server rejects non-members).
export function useCollaboration(roomId: string, userId: string | undefined, enabled: boolean): CollaborationState {
    // The Y.Doc's identity must stay stable for as long as the editor is bound to it,
    // so it is created lazily per room and replaced ONLY when roomId actually changes —
    // never from an effect cleanup. It used to be swapped in a cleanup, which React
    // StrictMode's double-invoke ran on mount: that destroyed the doc CodeMirror was
    // already bound to and installed a fresh one. CodeMirror never rebound (its effect
    // keys off `language`), so keystrokes landed in a dead doc while the provider synced
    // the replacement — the editor showed your code but the server still ran the seeded
    // template. A Y.Doc holds no OS resources, so dropping the old one to GC is fine.
    const ydocRef = useRef<Y.Doc | null>(null);
    const docRoomRef = useRef<string | null>(null);
    if (ydocRef.current === null || docRoomRef.current !== roomId) {
        ydocRef.current = new Y.Doc();
        docRoomRef.current = roomId;
    }

    const providerRef = useRef<HocuspocusProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [isSynced, setIsSynced] = useState(false);
    const [hasSynced, setHasSynced] = useState(false);
    const [syncError, setSyncError] = useState<string | null>(null);
    const [hasPendingChanges, setHasPendingChanges] = useState(false);

    useEffect(() => {
        if (!enabled || !userId) return;
        const ydoc = ydocRef.current!;
        let provider: HocuspocusProvider | null = null;
        let syncTimer: ReturnType<typeof setTimeout> | null = null;

        setIsSynced(false);
        setHasSynced(false);
        setSyncError(null);

        if (isHocuspocusConfigured && HOCUSPOCUS_URL) {
            syncTimer = setTimeout(() => {
                setSyncError('The shared room is taking longer than expected to synchronize.');
            }, 15000);
            provider = new HocuspocusProvider({
                url: HOCUSPOCUS_URL,
                name: roomId,
                document: ydoc,
                token: async () => {
                    if (isClerkConfigured) return (await getAuthToken()) || '';
                    return `dev:${userId}`;
                },
                onConnect: () => setIsConnected(true),
                onUnsyncedChanges: ({ number }) => setHasPendingChanges(number > 0),
                onSynced: ({ state }) => {
                    setIsSynced(state);
                    if (state) {
                        if (syncTimer) clearTimeout(syncTimer);
                        setHasSynced(true);
                        setSyncError(null);
                    }
                },
                onAuthenticationFailed: ({ reason }) => {
                    if (syncTimer) clearTimeout(syncTimer);
                    setSyncError(reason || 'The shared room could not be authenticated.');
                },
                onDisconnect: () => { setIsConnected(false); setIsSynced(false); },
            });
            providerRef.current = provider;
        } else {
            // No provider: the local doc is trivially "synced" — nothing is coming
            // over a wire, so the whiteboard can hydrate from it immediately.
            setIsConnected(true);
            setIsSynced(true);
            setHasSynced(true);
        }

        return () => {
            if (syncTimer) clearTimeout(syncTimer);
            provider?.destroy();
            providerRef.current = null;
            setIsConnected(false);
            setIsSynced(false);
        };
    }, [roomId, userId, enabled]);

    return {
        ydoc: ydocRef.current,
        provider: providerRef.current,
        isConnected,
        isSynced,
        hasSynced,
        syncError,
        hasPendingChanges,
    };
}
