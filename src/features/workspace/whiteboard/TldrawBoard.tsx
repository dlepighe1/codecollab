import React, { useEffect } from 'react';
import { Tldraw, useEditor } from '@tldraw/tldraw';
import '@tldraw/tldraw/tldraw.css';
import type * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { useTldrawSync } from './useTldrawSync';
import { useTldrawPresence } from './useTldrawPresence';

interface TldrawBoardProps {
    isDarkMode: boolean;
    // Optional so a board can still render standalone (playground, tests).
    ydoc?: Y.Doc | null;
    isSynced?: boolean;
    awareness?: Awareness | null;
    user?: { id: string; name: string; color: string; avatar?: string } | null;
}

const TldrawBoard: React.FC<TldrawBoardProps> = ({ isDarkMode, ydoc = null, isSynced = false, awareness = null, user = null }) => {
    return (
        <div className="h-full w-full relative overflow-hidden" style={{ position: 'relative' }}>
            <Tldraw licenseKey={import.meta.env.VITE_TLDRAW_LICENSE_KEY} options={{ maxPages: 1 }}>
                <ConfigureUser isDarkMode={isDarkMode} user={user} />
                <SyncBridge ydoc={ydoc} isSynced={isSynced} awareness={awareness} user={user} />
            </Tldraw>
        </div>
    );
};

function ConfigureUser({ isDarkMode, user }: { isDarkMode: boolean; user: TldrawBoardProps['user'] }) {
    const editor = useEditor();

    useEffect(() => {
        editor.user.updateUserPreferences({
            colorScheme: isDarkMode ? 'dark' : 'light',
            ...(user ? { id: user.id, name: user.name, color: user.color } : {}),
        });
    }, [editor, isDarkMode, user?.id, user?.name, user?.color]);

    return null;
}

/** Rendered inside <Tldraw> so the sync hook can reach the editor context. */
function SyncBridge({ ydoc, isSynced, awareness, user }: { ydoc: Y.Doc | null; isSynced: boolean; awareness: Awareness | null; user: TldrawBoardProps['user'] }) {
    useTldrawSync(ydoc, isSynced);
    useTldrawPresence(awareness, user ?? null);
    return null;
}

export default TldrawBoard;
