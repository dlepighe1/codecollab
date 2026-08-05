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
