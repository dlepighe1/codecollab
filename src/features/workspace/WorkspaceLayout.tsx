import React, { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { FileNode, RoomType, WorkspaceTheme, RemoteCursor, User, ExecAck } from '../../types';
import { WORKSPACE_THEME_CONFIG, LANGUAGE_MAP } from '../../constants';
import { useAuth } from '../auth/hooks/useAuth';
import { useSocket } from '../../stores/EventSocketContext';
import { useNavigate } from 'react-router-dom';
import CodeMirrorEditor from './editor/CodeMirrorEditor';
import {
    FileText, Play, Settings, Plus,
    Terminal as TerminalIcon, X, Code2, LogOut, Trash2,
    PenTool, PanelLeftClose, PanelLeftOpen,
    Loader2, FolderPlus, CircleUserRound, FolderTree, Bot
} from 'lucide-react';

import { addNodeToTree, removeNodeFromTree, updateNodeInTree, findNode } from './helpers/tree';
import ToastContainer from './components/ToastContainer';
import StatusBar from './components/StatusBar';
import { FileTreeItem, FileContextMenu } from './panels/FileExplorer';
import AIChatPanel from './panels/AIChatPanel';
import TerminalPanel from './panels/TerminalPanel';
import ParticipantsPanel from './participants/ParticipantsPanel';
import PresenceStrip from './participants/PresenceStrip';
import InviteModal from './participants/InviteModal';
import WorkspaceSettings from './settings/WorkspaceSettings';
import { FABController } from './FABController';
import { useKeyboardShortcut } from '../../hooks/useKeyboardShortcut';
import { useCollaboration } from './collaboration/useCollaboration';
import { useJoinApproval } from './hooks/useJoinApproval';
import { JoinApprovalModal } from './components/JoinApprovalModal';
import { WaitingForHost } from './components/WaitingForHost';
import { resolveRemoteCursors } from './collaboration/remoteCursors';
import { useReadiness } from './hooks/useReadiness';

type LayoutMode = 'connected' | 'separated';
type TerminalLine = { type: 'stdout' | 'stderr' | 'info' | 'system'; text: string };

const TldrawBoard = import.meta.env.VITE_ENABLE_WHITEBOARD === 'false' ? null : lazy(() => import('./whiteboard/TldrawBoard'));

// Client-side run gating (UX only — the server is the enforcement point, see
// runnableFile() in server/rooms/config.ts). Keyed by LANGUAGE_MAP[lang].runtime;
// cpp rooms carry runtime 'c++', so that's the live key (a bare 'cpp' key would be
// unreachable here — the map is keyed on runtime, not the LANGUAGE_MAP id).
const EXT_BY_LANG: Record<string, string> = { javascript: 'js', typescript: 'ts', python: 'py', java: 'java', 'c++': 'cpp', go: 'go' };
const fileMatchesRoomLanguage = (name: string, lang: string | undefined) =>
    !!name.includes('.') && name.split('.').pop()!.toLowerCase() === (EXT_BY_LANG[lang?.toLowerCase() ?? ''] ?? '__none__');

const findFirstFileId = (nodes: FileNode[]): string => {
    for (const node of nodes) {
        if (node.type === 'file') return node.id;
        const nested = findFirstFileId(node.children ?? []);
        if (nested) return nested;
    }
    return '';
};


export const Workspace = ({ mode, sessionName, language, roomId }: { mode: RoomType, sessionName: string, language: string, roomId: string }) => {
    const navigate = useNavigate();
    const runtime = useReadiness();
    const { user } = useAuth();
    const { socket, joinRoom, leaveRoom, pauseRoom, deleteSession, updateUserStatus, isConnected } = useSocket();
    const { phase: joinPhase, denyReason, requests: joinRequests, respond: respondToJoinRequest, markAdmitted, wasRecentlyApproved } = useJoinApproval(socket, roomId);

    // Realtime State
    const [toasts, setToasts] = useState<{ id: string, message: string, type: 'info' | 'warning' }[]>([]);
    const [remoteCursors, setRemoteCursors] = useState<RemoteCursor[]>([]);
    const [participants, setParticipants] = useState<User[]>([]);
    const [hostId, setHostId] = useState<string | null>(null);
    // Local participant's server-assigned palette color (Task 3), read off room-state.
    // Fixed for the room's lifetime — no other event needs to update it.
    const [myColor, setMyColor] = useState<string | null>(null);
    const [collabReady, setCollabReady] = useState(false);
    const [roomStateReady, setRoomStateReady] = useState(false);

    const [currentSessionName, setCurrentSessionName] = useState(sessionName);
    const [activeTab, setActiveTab] = useState<'editor' | 'whiteboard'>('editor');

    // Room metadata is authoritative. Keeping this empty prevents a late joiner
    // from flashing or editing a local Hello World before the room state arrives.
    const [files, setFiles] = useState<FileNode[]>([]);
    const [activeFileId, setActiveFileId] = useState<string>('');
    const [currentLanguage, setCurrentLanguage] = useState(language);

    // Layout State
    const [layoutMode, setLayoutMode] = useState<LayoutMode>('connected');
    const [isExplorerOpen, setIsExplorerOpen] = useState(window.innerWidth >= 768);
    const [isConsoleOpen, setIsConsoleOpen] = useState(true);
    const [terminalOutput, setTerminalOutput] = useState<TerminalLine[]>([]);
    const [isRunning, setIsRunning] = useState(false);
    const [isAiOpen, setIsAiOpen] = useState(() => window.innerWidth >= 1280);
    const [showStatusBar, setShowStatusBar] = useState(user?.preferences?.showStatusBar ?? true);

    const [isSplit, setIsSplit] = useState(false);
    const [activePane, setActivePane] = useState<'primary' | 'secondary'>('primary');
    const [secondaryFileId, setSecondaryFileId] = useState<string | null>(null);

    const [showSettings, setShowSettings] = useState(false);
    const [showInvite, setShowInvite] = useState(false);
    const [showUserMenu, setShowUserMenu] = useState(false);
    const [theme, setTheme] = useState<WorkspaceTheme>('Default');

    const [fontSize, setFontSize] = useState(14);
    const [minimapEnabled, setMinimapEnabled] = useState(false);
    const [terminalFontSize, setTerminalFontSize] = useState(12);
    const [executionMeta, setExecutionMeta] = useState(false);

    const [fabEnabled, setFabEnabled] = useState(false);
    const [fabOpen, setFabOpen] = useState(false);
    const [fabColor, setFabColor] = useState<'colorful' | 'theme'>('theme');
    const [toastSounds, setToastSounds] = useState(true);

    const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
    const [contextMenu, setContextMenu] = useState<{ x: number, y: number, fileId: string, nodeType: 'file' | 'folder' } | null>(null);
    const [cursorPosition, setCursorPosition] = useState<{ lineNumber: number, column: number }>({ lineNumber: 1, column: 1 });

    // Drag and Drop State
    const [draggedNode, setDraggedNode] = useState<FileNode | null>(null);

    // User Menu Ref
    const userMenuRef = useRef<HTMLDivElement>(null);

    // Resizing State
    const [explorerWidth, setExplorerWidth] = useState(256);
    const [consoleHeight, setConsoleHeight] = useState(200);
    const [splitRatio, setSplitRatio] = useState(0.5);
    const [isResizing, setIsResizing] = useState<null | 'explorer' | 'console' | 'split'>(null);
    const editorsContainerRef = useRef<HTMLDivElement>(null);

    const currentThemeConfig = WORKSPACE_THEME_CONFIG[theme];

    useKeyboardShortcut([
        { key: 'b', ctrlKey: true, action: () => setIsExplorerOpen(prev => !prev) },
        { key: '`', ctrlKey: true, action: () => setIsConsoleOpen(prev => !prev) },
        { key: 'l', ctrlKey: true, action: () => setIsAiOpen(prev => !prev) },
        { key: 'F', ctrlKey: true, shiftKey: true, action: () => setFabEnabled(prev => !prev) },
    ]);

    const { ydoc, provider, isSynced, hasSynced, syncError, hasPendingChanges } = useCollaboration(roomId, user?.id, collabReady);

    useEffect(() => {
        const warn = (event: BeforeUnloadEvent) => {
            if (provider?.hasUnsyncedChanges) { event.preventDefault(); event.returnValue = ''; }
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [provider]);

    const getYText = (fileId: string) => ydoc.getText(`file:${fileId}`);

    const isLightMode = theme === 'Snow White';

    const hasUnsavedChanges = useRef(false);
    const filesRef = useRef(files);
    const sessionCleanupIntent = useRef<'pause' | 'leave' | 'end'>('pause');
    const idleTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => { filesRef.current = files; }, [files]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) { setShowUserMenu(false); }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    // Update presence based on tab switch
    useEffect(() => {
        if (socket && isConnected) {
            updateUserStatus(roomId, 'active');
            socket.emit('user:presence-update', { roomId, activeTab });
        }
    }, [activeTab, socket, isConnected, roomId, user]);

    useEffect(() => {
        const handleActivity = () => {
            if (document.visibilityState !== "visible") return;
            if (idleTimeoutRef.current) { clearTimeout(idleTimeoutRef.current); idleTimeoutRef.current = null; }
            idleTimeoutRef.current = setTimeout(() => { updateUserStatus(roomId, 'away'); }, 15000);
            updateUserStatus(roomId, 'active');
        };
        let throttleTimeout: ReturnType<typeof setTimeout> | null = null;
        const throttledActivity = () => {
            if (!throttleTimeout) { handleActivity(); throttleTimeout = setTimeout(() => { throttleTimeout = null; }, 2000); }
            else { if (idleTimeoutRef.current) { clearTimeout(idleTimeoutRef.current); idleTimeoutRef.current = setTimeout(() => { updateUserStatus(roomId, 'away'); }, 15000); } }
        };
        const visibilityChanged = () => { if (document.hidden) updateUserStatus(roomId, 'away'); };
        document.addEventListener('visibilitychange', visibilityChanged);
        window.addEventListener('mousemove', throttledActivity);
        window.addEventListener('keydown', throttledActivity);
        window.addEventListener('click', throttledActivity);
        idleTimeoutRef.current = setTimeout(() => { updateUserStatus(roomId, 'away'); }, 15000);
        return () => {
            document.removeEventListener('visibilitychange', visibilityChanged);
            window.removeEventListener('mousemove', throttledActivity);
            window.removeEventListener('keydown', throttledActivity);
            window.removeEventListener('click', throttledActivity);
            if (idleTimeoutRef.current) clearTimeout(idleTimeoutRef.current);
            if (throttleTimeout) clearTimeout(throttleTimeout);
        };
    }, [roomId, updateUserStatus]);

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isResizing) return;
            e.preventDefault();
            if (isResizing === 'explorer') { setExplorerWidth(Math.max(160, Math.min(600, e.clientX))); }
            else if (isResizing === 'console') {
                const availableHeight = editorsContainerRef.current?.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
                setConsoleHeight(Math.max(120, Math.min(availableHeight * 0.58, window.innerHeight - e.clientY - 38)));
            }
            else if (isResizing === 'split' && editorsContainerRef.current) {
                const rect = editorsContainerRef.current.getBoundingClientRect();
                const nextRatio = window.innerWidth < 900
                    ? (e.clientY - rect.top) / rect.height
                    : (e.clientX - rect.left) / rect.width;
                setSplitRatio(Math.max(0.2, Math.min(0.8, nextRatio)));
            }
        };
        const handleMouseUp = () => { setIsResizing(null); document.body.style.cursor = 'default'; document.body.style.userSelect = 'auto'; };
        if (isResizing) { window.addEventListener('mousemove', handleMouseMove); window.addEventListener('mouseup', handleMouseUp); document.body.style.cursor = isResizing === 'console' ? 'row-resize' : 'col-resize'; document.body.style.userSelect = 'none'; }
        return () => { window.removeEventListener('mousemove', handleMouseMove); window.removeEventListener('mouseup', handleMouseUp); };
    }, [isResizing]);

    useEffect(() => {
        if (!socket || !roomId) return;
        const onRoomState = ({ files: initialFiles, participants: initialParticipants }: { files: FileNode[]; participants: User[] }) => {
            const authoritativeFiles = initialFiles ?? [];
            setFiles(authoritativeFiles);
            setActiveFileId((current) => findNode(authoritativeFiles, current)?.type === 'file' ? current : findFirstFileId(authoritativeFiles));
            setRoomStateReady(true);
            if (initialParticipants) {
                setParticipants(initialParticipants);
                const me = initialParticipants.find(p => p.id === user?.id);
                if (me?.color) setMyColor(me.color);
            }
            // Receiving room-state means we're admitted — covers both the direct-join
            // path and the join-approval path (host approved, then room-state arrives).
            markAdmitted();
            // Membership is now registered server-side — safe to connect Hocuspocus.
            setCollabReady(true);
        };
        const onRoomConfig = (config: { language?: string; name?: string; hostId?: string }) => {
            if (config.language) setCurrentLanguage(config.language);
            if (config.name) setCurrentSessionName(config.name);
            if (config.hostId) setHostId(config.hostId);
        };
        const onTerminalOutput = (line: TerminalLine) => {
            setTerminalOutput(prev => [...prev.slice(-499), line]);
            if (!isConsoleOpen) setIsConsoleOpen(true);
        };
        const onUserJoined = (joinedUser: User) => {
            setParticipants(prev => {
                const idx = prev.findIndex(p => p.id === joinedUser.id);
                if (idx !== -1) { const newArr = [...prev]; newArr[idx] = joinedUser; return newArr; }
                return [...prev, joinedUser];
            });
            // Join toast now follows the host's notifyOnJoin setting — see the
            // 'join-notification' listener below (host-only by server construction).
        };
        // Host-only: the server only emits this when notifyOnJoin is true for the room's
        // host, and only to the host's own sockets. Suppress the toast for a user the host
        // just approved via the modal (respond() records the name for a short window) —
        // otherwise the host gets a redundant "X joined" right after clicking "Let them in".
        const onJoinNotification = ({ userName }: { userName: string }) => {
            if (wasRecentlyApproved(userName)) return;
            addToast(`${userName} joined the session`, 'info');
        };
        const onUserPaused = ({ userId }: { userId: string }) => { setParticipants(prev => prev.map(p => p.id === userId ? { ...p, status: 'paused' as const } : p)); };
        const onUserUpdated = (updatedUser: User) => { setParticipants(prev => prev.map(p => p.id === updatedUser.id ? { ...p, ...updatedUser } : p)); };
        const onUserLeft = ({ userId, userName }: { userId: string; userName?: string }) => {
            setParticipants(prev => prev.filter(p => p.id !== userId));
            addToast(`${userName || 'A participant'} left the session`, 'warning');
        };
        const onUserKicked = ({ userId }: { userId: string }) => {
            if (userId === user?.id) {
                alert('You have been kicked from the room.');
                navigate('/dashboard');
            } else {
                setParticipants(prev => prev.filter(p => p.id !== userId));
            }
        };
        const onSessionEnded = () => { alert("The host has ended this session."); navigate('/dashboard'); };

        const onFileCreate = ({ file, parentId }: { file: FileNode, parentId?: string }) => {
            setFiles(prev => addNodeToTree(prev, parentId || null, file));
            addToast(`${file.type === 'folder' ? 'Folder' : 'File'} ${file.name} created`, 'info');
        };
        // The server refused a change already shown here: go back to the real tree.
        const onFileRejected = ({ files: actual, reason }: { files: FileNode[]; reason: string }) => {
            setFiles(actual);
            setActiveFileId((current) => findNode(actual, current)?.type === 'file' ? current : findFirstFileId(actual));
            setSecondaryFileId((current) => current && findNode(actual, current) ? current : null);
            addToast(reason, 'warning');
        };
        const onFileDelete = ({ fileId }: { fileId: string }) => {
            setFiles(prev => removeNodeFromTree(prev, fileId));
            if (activeFileId === fileId) setActiveFileId(files.find(f => f.id !== fileId)?.id || '');
            if (secondaryFileId === fileId) setSecondaryFileId(null);
            addToast('Item deleted', 'warning');
        };
        const onFileRename = ({ fileId, name }: { fileId: string; name: string }) => setFiles(prev => updateNodeInTree(prev, fileId, { name }));
        const onFileMove = ({ fileId, targetFolderId }: { fileId: string; targetFolderId: string | null }) => {
            setFiles(prev => {
                const temp = removeNodeFromTree(prev, fileId);
                const nodeToMove = findNode(filesRef.current, fileId);
                if (!nodeToMove) return prev;
                return addNodeToTree(temp, targetFolderId, nodeToMove);
            });
        };
        socket.on('room-state', onRoomState);
        socket.on('room-config', onRoomConfig);
        socket.on('terminal:output', onTerminalOutput);
        socket.on('user:joined', onUserJoined);
        socket.on('user:paused', onUserPaused);
        socket.on('user:updated', onUserUpdated);
        socket.on('user:left', onUserLeft);
        socket.on('user:kicked', onUserKicked);
        socket.on('session-ended', onSessionEnded);
        socket.on('file:create', onFileCreate);
        socket.on('file:rejected', onFileRejected);
        socket.on('file:delete', onFileDelete);
        socket.on('file:rename', onFileRename);
        socket.on('file:move', onFileMove);
        socket.on('join-notification', onJoinNotification);

        const rejoin = () => joinRoom(roomId, { language, name: sessionName, type: mode });
        socket.on('connect', rejoin);
        if (socket.connected) rejoin();
        return () => {
            socket.off('connect', rejoin);
            socket.off('room-state', onRoomState); socket.off('room-config', onRoomConfig); socket.off('terminal:output', onTerminalOutput);
            socket.off('user:joined', onUserJoined); socket.off('user:paused', onUserPaused); socket.off('user:updated', onUserUpdated);
            socket.off('user:left', onUserLeft); socket.off('user:kicked', onUserKicked); socket.off('session-ended', onSessionEnded);
            socket.off('file:rejected', onFileRejected);
            socket.off('file:create', onFileCreate); socket.off('file:delete', onFileDelete);
            socket.off('file:rename', onFileRename); socket.off('file:move', onFileMove);
            socket.off('join-notification', onJoinNotification);
            if (sessionCleanupIntent.current === 'end' || sessionCleanupIntent.current === 'leave') { leaveRoom(roomId); } else { pauseRoom(roomId); }
        };
    }, [socket, roomId, user, navigate, joinRoom, leaveRoom, pauseRoom, language, sessionName, mode]);

    useEffect(() => {
        const interval = setInterval(() => {
            if (hasUnsavedChanges.current && filesRef.current.length > 0) { try { localStorage.setItem(`codecollab_room_${roomId}_files`, JSON.stringify(filesRef.current)); hasUnsavedChanges.current = false; } catch { addToast('Local recovery copy could not be saved. Keep this page open until synchronization completes.', 'warning'); } }
        }, 30000);
        return () => clearInterval(interval);
    }, [roomId]);

    const addToast = (message: string, type: 'info' | 'warning') => {
        const id = Date.now().toString();
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
    };
    useEffect(() => { setTerminalOutput(prev => prev.at(-1)?.text === runtime.message ? prev : [...prev.slice(-499), { type: 'info', text: runtime.message }]); }, [runtime.message]);

    // Awareness identity: y-codemirror.next reads user.name/color/colorLight for
    // remote selections. Avatar/id also power our editor and whiteboard presence.
    useEffect(() => {
        if (!provider || !user) return;
        const c = myColor ?? '#8b67e8';
        provider.awareness?.setLocalStateField('user', { id: user.id, name: user.name, avatar: user.avatar, color: c, colorLight: c + '33' });
    }, [provider, myColor, user]);

    useEffect(() => {
        provider?.awareness?.setLocalStateField('workspace', { activeTab });
    }, [provider, activeTab]);

    useEffect(() => {
        const awareness = provider?.awareness;
        if (!awareness) {
            setRemoteCursors([]);
            return;
        }
        const updateCursors = () => setRemoteCursors(resolveRemoteCursors(awareness.getStates(), awareness.clientID, ydoc, filesRef.current));
        awareness.on('change', updateCursors);
        updateCursors();
        return () => awareness.off('change', updateCursors);
    }, [provider, ydoc, files]);
    // RULES-OF-HOOKS SENTINEL: last hook above. Add new hooks ABOVE this line only.

    const activeFile = findNode(files, activeFileId);
    const secondaryFile = findNode(files, secondaryFileId || '');

    // Run gating (UX only — server enforces via runnableFile()). Not a hook: plain
    // derived values recomputed each render, safe below the rules-of-hooks sentinel.
    const roomLangConfig = LANGUAGE_MAP[currentLanguage] || LANGUAGE_MAP['javascript'];
    const runnable = !!activeFile && activeFile.type === 'file' && fileMatchesRoomLanguage(activeFile.name, roomLangConfig.runtime);
    const secondaryRunnable = !!secondaryFile && secondaryFile.type === 'file' && fileMatchesRoomLanguage(secondaryFile.name, roomLangConfig.runtime);
    const runDisabledTitle = `This is a ${roomLangConfig.runtime} room — only .${EXT_BY_LANG[roomLangConfig.runtime?.toLowerCase()] ?? '?'} files can run`;

    const updateFileContent = (value: string | undefined, fileId: string) => {
        setFiles(prev => updateNodeInTree(prev, fileId, { content: value || '' }));
        hasUnsavedChanges.current = true;
    };

    const handleCursorChange = (pos: { lineNumber: number; column: number }) => {
        setCursorPosition(pos);
    };

    const emitLine = (type: TerminalLine['type'], text: string) => {
        const line: TerminalLine = { type, text };
        setTerminalOutput(prev => [...prev.slice(-499), line]);
        // The server drops lines over 10,000 characters, so shorten what others receive.
        const shared = text.length > 10_000 ? `${text.slice(0, 9_900)}\n… (shortened; run the file to see all output)` : text;
        socket?.emit('terminal:output', { roomId, line: { type, text: shared } });
    };

    const handleRunCode = async (targetFile: FileNode | null | undefined) => {
        if (isRunning || !runtime.available || !isSynced || provider?.hasUnsyncedChanges) return;
        if (!targetFile || targetFile.type === 'folder') return;
        if (!socket || !isConnected) {
            emitLine('stderr', 'Not connected to the server.');
            return;
        }
        // Defense in depth: the Run buttons are already disabled when !runnable, but
        // guard here too in case handleRunCode ever gets a non-button call site.
        if (!fileMatchesRoomLanguage(targetFile.name, roomLangConfig.runtime)) {
            emitLine('stderr', runDisabledTitle);
            return;
        }
        setIsRunning(true);
        if (!isConsoleOpen) setIsConsoleOpen(true);
        setTerminalOutput([]);
        // The ▶ running indicator is execution metadata — gated behind the setting.
        if (executionMeta) emitLine('system', `▶ Running ${targetFile.name}…`);

        const startedAt = Date.now();
        // The server reads file content itself (Hocuspocus/Redis is the source of
        // truth) — the client only needs to name the file to run.
        const result = await new Promise<ExecAck>((resolve) => {
            const timeout = setTimeout(() => resolve({ stdout: '', stderr: 'Execution timed out after 50 seconds.', exitCode: 1, kind: 'executor-down' }), 50000);
            socket.emit('execute-code', { roomId, fileId: targetFile.id }, (res: ExecAck) => {
                clearTimeout(timeout);
                resolve(res);
            });
        });
        const elapsed = Date.now() - startedAt;

        // Program output is ALWAYS shown — never gated behind executionMeta.
        if (result.stdout) emitLine('stdout', result.stdout);
        if (result.stderr) emitLine('stderr', result.stderr);
        switch (result.kind) {
            // ✓/✗ timing + exit-code lines are metadata → only with the setting on.
            case 'success': if (executionMeta) emitLine('system', `✓ exited 0 in ${elapsed}ms`); break;
            case 'runtime-error': if (executionMeta) emitLine('system', `✗ exited ${result.exitCode} in ${elapsed}ms`); break;
            case 'compile-error': if (executionMeta) emitLine('system', '✗ compilation failed'); break;
            case 'quota': case 'rate-limited': case 'busy': case 'not-runnable': case 'forbidden': break; // stderr already explains
            // Essential feedback, always shown — but the server's executor-down stderr
            // already ends with "(npm run piston:up)", so only add the tip when it didn't.
            case 'executor-down': if (!result.stderr) emitLine('info', 'Tip: start the local execution engine with `npm run piston:up`.'); break;
        }

        setIsRunning(false);
    };

    const handleRenameFile = (newName: string) => {
        if (renamingFileId) {
            setFiles(prev => updateNodeInTree(prev, renamingFileId, { name: newName }));
            if (socket) socket.emit('file:rename', { roomId, fileId: renamingFileId, name: newName });
            setRenamingFileId(null);
        }
    };

    const handleFileAction = (action: string) => {
        if (!contextMenu) return;
        const { fileId, nodeType } = contextMenu;

        if (action === 'Split Screen') {
            if (nodeType === 'file') { setIsSplit(true); setSecondaryFileId(fileId); setActivePane('secondary'); }
        } else if (action === 'Delete') {
            if (files.length <= 1 && files[0].id === fileId) { alert("Cannot delete the last item."); return; }
            setFiles(prev => removeNodeFromTree(prev, fileId));
            if (activeFileId === fileId) setActiveFileId(files.find(f => f.id !== fileId)?.id || '');
            if (secondaryFileId === fileId) setSecondaryFileId(null);
            if (socket) socket.emit('file:delete', { roomId, fileId });
        } else if (action === 'Rename') {
            setRenamingFileId(fileId);
        } else if (action === 'Download') {
            const file = findNode(files, fileId);
            if (file && file.type === 'file') {
                // Content lives in the Y.Doc now; tree content is a legacy fallback.
                const blob = new Blob([getYText(fileId).toString() || file.content || ''], { type: 'text/plain' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
            }
        } else if (action === 'New File') {
            createNewFile(fileId);
        } else if (action === 'New Folder') {
            createNewFolder(fileId);
        }
    };

    const createNewFile = (parentId?: string) => {
        const config = LANGUAGE_MAP[currentLanguage] || LANGUAGE_MAP['javascript'];
        const newFile: FileNode = { id: `file-${Date.now()}`, name: `untitled.${config.ext}`, type: 'file', language: currentLanguage, content: '' };
        setFiles(prev => addNodeToTree(prev, parentId || null, newFile));
        if (activePane === 'primary') setActiveFileId(newFile.id); else setSecondaryFileId(newFile.id);
        if (socket) socket.emit('file:create', { roomId, file: newFile, parentId });
        setRenamingFileId(newFile.id);
    };

    const createNewFolder = (parentId?: string) => {
        const newFolder: FileNode = { id: `folder-${Date.now()}`, name: `New Folder`, type: 'folder', children: [], isOpen: true };
        setFiles(prev => addNodeToTree(prev, parentId || null, newFolder));
        if (socket) socket.emit('file:create', { roomId, file: newFolder, parentId });
        setRenamingFileId(newFolder.id);
    };

    const handleDragStart = (e: React.DragEvent, node: FileNode) => {
        setDraggedNode(node);
        e.dataTransfer.setData('text/plain', node.id);
        e.dataTransfer.effectAllowed = 'move';
    };

    const handleDragOver = (e: React.DragEvent, node: FileNode) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };

    const handleDrop = (e: React.DragEvent, targetNode: FileNode) => {
        e.preventDefault();
        const draggedId = e.dataTransfer.getData('text/plain');
        if (draggedId && draggedId !== targetNode.id && targetNode.type === 'folder') {
            setFiles(prev => {
                const temp = removeNodeFromTree(prev, draggedId);
                const nodeToMove = draggedNode || findNode(files, draggedId);
                if (!nodeToMove) return prev;
                return addNodeToTree(temp, targetNode.id, nodeToMove);
            });
            if (socket) { socket.emit('file:move', { roomId, fileId: draggedId, targetFolderId: targetNode.id }); }
        }
        setDraggedNode(null);
    };

    const onFileSelect = (node: FileNode) => {
        if (node.type === 'folder') return;
        if (activePane === 'primary') { setActiveFileId(node.id); } else { setSecondaryFileId(node.id); }
    };

    const handleKick = (targetUserId: string) => { if (socket) socket.emit('kick-user', { roomId, targetUserId }); };

    const handleFollow = (targetUserId: string) => {
        const targetUser = participants.find(p => p.id === targetUserId);
        if (!targetUser) return;

        const targetTab = targetUser.activeTab || 'editor';
        setActiveTab(targetTab);

        if (targetTab === 'editor') {
            const cursor = remoteCursors.find(c => c.userId === targetUserId);
            if (cursor) {
                if (cursor.fileId !== activeFileId) {
                    setActiveFileId(cursor.fileId);
                }
                addToast(`Following ${cursor.userName} in ${cursor.fileId}`, 'info');
            } else {
                addToast(`${targetUser.name} is in Editor but cursor position is unknown.`, 'warning');
            }
        } else {
            addToast(`Following ${targetUser.name} on the Whiteboard`, 'info');
        }
    };

    const isSeparated = layoutMode === 'separated';
    const isObsidian = theme === 'Obsidian Black';
    const isFocusFusion = theme === 'Default';
    const bgStyle = (isObsidian && isSeparated) ? '#111111' : currentThemeConfig.ui.bg;
    const chromeThemeConfig = isFocusFusion ? {
        ...currentThemeConfig,
        ui: {
            ...currentThemeConfig.ui,
            bg: '#eef5fc',
            sidebar: '#f8fbff',
            header: 'rgba(248, 251, 255, 0.86)',
            border: '#bdcce0',
            text: '#101b34',
            glass: 'rgba(248, 251, 255, 0.82)',
            menuBg: '#f8fbff',
            panelBg: 'rgba(248, 251, 255, 0.9)'
        }
    } : currentThemeConfig;

    // Joiner isn't admitted yet (host has join-approval on) — show the waiting/denied
    // pane instead of the workspace body. collabReady only flips true inside onRoomState
    // above, so Hocuspocus never connects while we're stuck here.
    // RULES-OF-HOOKS GUARD: this early return must stay below every hook call (see sentinel ~line 309). No lint enforces this — repo has no ESLint.
    if (joinPhase === 'waiting' || joinPhase === 'denied') {
        return <WaitingForHost denied={joinPhase === 'denied'} reason={denyReason} />;
    }

    if (syncError && !hasSynced) {
        return (
            <main className="fixed inset-0 grid place-items-center bg-[#eef5fc] px-6 text-[#101b34]">
                <div className="max-w-md rounded-3xl border border-[#bdcce0] bg-white/80 p-8 text-center shadow-xl backdrop-blur-xl">
                    <h1 className="text-lg font-semibold">Room synchronization paused</h1>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{syncError}</p>
                    <button onClick={() => navigate('/dashboard')} className="mt-6 min-h-11 rounded-xl bg-[#3157d5] px-5 text-sm font-semibold text-white transition hover:brightness-105">Back to dashboard</button>
                </div>
            </main>
        );
    }

    if (!roomStateReady || !hasSynced) {
        return (
            <main className="fixed inset-0 grid place-items-center bg-[#eef5fc] px-6 text-[#101b34]">
                <div role="status" aria-live="polite" className="flex max-w-md items-center gap-4 rounded-3xl border border-[#bdcce0] bg-white/80 px-7 py-6 shadow-xl backdrop-blur-xl">
                    <Loader2 className="h-6 w-6 shrink-0 animate-spin text-[#3157d5]" aria-hidden="true" />
                    <div>
                        <h1 className="text-sm font-semibold">Syncing room</h1>
                        <p className="mt-1 text-xs leading-5 text-slate-600">Loading the latest files, editor state, and shared canvas.</p>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <div
            className="focus-workspace fixed inset-0 overflow-hidden font-sans transition-colors duration-300"
            data-focus-fusion={isFocusFusion ? 'true' : 'false'}
            style={{
                background: bgStyle,
                color: currentThemeConfig.ui.text,
                zIndex: 10,
                '--focus-accent': currentThemeConfig.ui.accent,
                '--focus-collab': currentThemeConfig.ui.secondaryAccent,
                '--focus-editor': currentThemeConfig.ui.panelBg,
                '--focus-editor-line': currentThemeConfig.ui.border,
                '--focus-chrome': chromeThemeConfig.ui.glass,
                '--focus-chrome-solid': chromeThemeConfig.ui.menuBg,
                '--focus-chrome-text': chromeThemeConfig.ui.text,
                '--focus-chrome-line': chromeThemeConfig.ui.border,
            } as React.CSSProperties}
        >
            <ToastContainer toasts={toasts} removeToast={(id) => setToasts(prev => prev.filter(t => t.id !== id))} />

            {/* ── Header ─────────────────────────────────────────────────────── */}
            <header
                className="focus-workspace-header absolute z-30 flex flex-row items-center justify-between"
                style={{ background: chromeThemeConfig.ui.header, borderColor: chromeThemeConfig.ui.border, color: chromeThemeConfig.ui.text }}
            >
                {/* Left — logo + session breadcrumb */}
                <div className="focus-workspace-identity">
                    <button
                        onClick={() => navigate('/dashboard')}
                        className="focus-brand-link"
                        aria-label="Go to dashboard"
                    >
                        <div className="p-1.5 rounded-lg" style={{ background: currentThemeConfig.ui.accent, borderRadius: '8px', padding: '6px' }}>
                            <Code2 className="w-4 h-4" style={{ width: '16px', height: '16px', color: theme === 'Obsidian Black' ? '#101b34' : '#fff' }} />
                        </div>
                        <span className="focus-brand-name">CodeCollab</span>
                    </button>

                    <div className="focus-header-divider" />

                    <div className="focus-session-copy">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                            <span className="focus-session-name">{currentSessionName}</span>
                            <span className="rounded-lg px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider" style={{ background: `${currentThemeConfig.ui.accent}22`, color: currentThemeConfig.ui.accent, border: `1px solid ${currentThemeConfig.ui.accent}40` }}>{mode}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px' }}>
                            <span className="font-mono text-xs font-semibold uppercase tracking-wider opacity-45">{currentLanguage}</span>
                            <span className="text-xs opacity-20" aria-hidden="true">·</span>
                            <span className="select-all font-mono text-xs opacity-30" title="Room ID">{roomId}</span>
                        </div>
                    </div>
                </div>

                {/* Center — tab switcher */}
                <div className="focus-view-switcher" role="tablist" aria-label="Workspace view">
                    <button
                        onClick={() => setActiveTab('editor')}
                        className={`focus-view-tab ${activeTab === 'editor' ? 'is-active' : ''}`}
                        role="tab"
                        aria-selected={activeTab === 'editor'}
                    >
                        <Code2 style={{ width: '13px', height: '13px' }} /> Editor
                    </button>
                    <button
                        onClick={() => setActiveTab('whiteboard')}
                        disabled={!TldrawBoard}
                        title={TldrawBoard ? 'Whiteboard' : 'Whiteboard is not enabled on this deployment'}
                        className={`focus-view-tab focus-view-tab-collab ${activeTab === 'whiteboard' ? 'is-active' : ''}`}
                        role="tab"
                        aria-selected={activeTab === 'whiteboard'}
                    >
                        <PenTool style={{ width: '13px', height: '13px' }} /> Whiteboard
                    </button>
                </div>

                {/* Right — participants + user menu */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                    {(mode === 'Collab' || mode === 'Interview') && (<ParticipantsPanel themeConfig={chromeThemeConfig} onInvite={() => setShowInvite(true)} participants={participants} currentUserId={user?.id} hostId={hostId} onKick={handleKick} onFollow={handleFollow} />)}
                    <div className="relative" ref={userMenuRef}>
                        <button
                            onClick={() => setShowUserMenu(!showUserMenu)}
                            aria-label="Open workspace account menu"
                            aria-expanded={showUserMenu}
                            className="flex min-h-11 items-center gap-3 rounded-xl border border-transparent py-1.5 pl-3 pr-1.5 outline-none transition-colors duration-200 hover:bg-blue-500/[0.06]"
                            onMouseEnter={e => (e.currentTarget.style.borderColor = chromeThemeConfig.ui.border)}
                            onMouseLeave={e => (e.currentTarget.style.borderColor = 'transparent')}
                        >
                            <div className="text-right hidden sm:flex flex-col justify-center translate-y-[1px]">
                                <div className="mb-1 text-sm font-bold leading-none tracking-tight" style={{ color: chromeThemeConfig.ui.text }}>{user?.name || 'Developer'}</div>
                                <div className="text-xs font-bold uppercase leading-none tracking-widest" style={{ color: currentThemeConfig.ui.secondaryAccent }}>{user?.tier || 'Free'} Plan</div>
                            </div>
                            <div className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full" style={{ border: `1px solid ${chromeThemeConfig.ui.border}` }}>
                                {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : <CircleUserRound className="h-5 w-5 opacity-60" aria-hidden="true" />}
                                <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-green-500 rounded-full border-2" style={{ borderColor: chromeThemeConfig.ui.header }}></div>
                            </div>
                        </button>
                        {showUserMenu && (
                            <div className="absolute top-full right-0 mt-3 w-52 overflow-hidden rounded-xl shadow-2xl animate-fade-in border z-50 backdrop-blur-xl" style={{ backgroundColor: chromeThemeConfig.ui.menuBg, borderColor: chromeThemeConfig.ui.border }}>
                                <button onClick={() => { setShowSettings(true); setShowUserMenu(false); }} className="w-full text-left px-4 py-2.5 text-sm hover:brightness-105 flex items-center gap-2 transition" style={{ color: chromeThemeConfig.ui.text }} onMouseEnter={(e) => e.currentTarget.style.backgroundColor = chromeThemeConfig.ui.border} onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}>
                                    <Settings className="w-4 h-4 opacity-70" /> Settings
                                </button>
                                <div className="h-px bg-white/5 my-1" />
                                {user?.id === hostId ? (
                                    <button onClick={() => { sessionCleanupIntent.current = 'end'; deleteSession(roomId); navigate('/dashboard'); }} className="w-full text-left px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 flex items-center gap-2 transition"><Trash2 className="w-4 h-4" /> End Session</button>
                                ) : (
                                    <button onClick={() => { sessionCleanupIntent.current = 'leave'; deleteSession(roomId); navigate('/dashboard'); }} className="w-full text-left px-4 py-2.5 text-sm text-red-500 hover:bg-red-500/10 flex items-center gap-2 transition"><LogOut className="w-4 h-4" /> Leave Session</button>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </header>

            <div
                className={`focus-workspace-body absolute flex min-h-0 overflow-hidden ${(showStatusBar && activeTab === 'editor') ? 'has-status' : ''} ${isSeparated ? 'is-separated' : ''}`}
            >
                <nav className="focus-activity-rail" aria-label="Workspace tools" style={{ color: chromeThemeConfig.ui.text }}>
                    <button className={`focus-rail-button ${isExplorerOpen ? 'is-active' : ''}`} onClick={() => setIsExplorerOpen(!isExplorerOpen)} aria-pressed={isExplorerOpen} title="Files (Ctrl+B)">
                        <FolderTree className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span className="sr-only">Files</span>
                    </button>
                    <button disabled={!TldrawBoard} className={`focus-rail-button ${activeTab === 'whiteboard' ? 'is-active is-collab' : ''}`} onClick={() => setActiveTab(activeTab === 'whiteboard' ? 'editor' : 'whiteboard')} aria-pressed={activeTab === 'whiteboard'} title={TldrawBoard ? 'Whiteboard' : 'Whiteboard is not enabled on this deployment'}>
                        <PenTool className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span className="sr-only">Whiteboard</span>
                    </button>
                    <button className={`focus-rail-button ${isConsoleOpen ? 'is-active' : ''}`} onClick={() => setIsConsoleOpen(!isConsoleOpen)} aria-pressed={isConsoleOpen} title="Output (Ctrl+`)">
                        <TerminalIcon className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span className="sr-only">Output</span>
                    </button>
                    <button className={`focus-rail-button ${isAiOpen ? 'is-active' : ''}`} onClick={() => setIsAiOpen(!isAiOpen)} aria-pressed={isAiOpen} title="Code assistant (Ctrl+L)">
                        <Bot className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span className="sr-only">Code assistant</span>
                    </button>
                    <button className="focus-rail-button focus-rail-settings" onClick={() => setShowSettings(true)} title="Workspace settings">
                        <Settings className="h-[18px] w-[18px]" aria-hidden="true" />
                        <span className="sr-only">Workspace settings</span>
                    </button>
                </nav>

                {/* File Explorer */}
                <div
                    className={`focus-explorer relative z-20 flex min-h-0 min-w-0 shrink-0 flex-col overflow-hidden ${isResizing === 'explorer' ? '' : 'transition-opacity duration-200'} ${isExplorerOpen ? 'is-open' : 'is-closed'}`}
                    style={{
                        width: isExplorerOpen ? `${explorerWidth}px` : '0px',
                        background: chromeThemeConfig.ui.glass,
                        borderColor: chromeThemeConfig.ui.border,
                        color: chromeThemeConfig.ui.text,
                    }}
                >
                    <div className="focus-panel-header">
                        <div className={`flex items-center gap-2 overflow-hidden whitespace-nowrap transition-opacity duration-200 ${isExplorerOpen ? 'opacity-100' : 'opacity-0 w-0'}`}>
                            <span className="pl-1 text-xs font-bold uppercase tracking-widest opacity-50">Explorer</span>
                        </div>
                        <div className="flex items-center gap-1">
                            {isExplorerOpen && (
                                <>
                                    <button onClick={() => createNewFile()} className="focus-icon-button" title="New File"><Plus className="w-3.5 h-3.5" /></button>
                                    <button onClick={() => createNewFolder()} className="focus-icon-button" title="New Folder"><FolderPlus className="w-3.5 h-3.5" /></button>
                                </>
                            )}
                            <button onClick={() => setIsExplorerOpen(!isExplorerOpen)} className="focus-icon-button" title={isExplorerOpen ? "Collapse" : "Expand"}>
                                {isExplorerOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-4 h-4" />}
                            </button>
                        </div>
                    </div>
                    <div className={`focus-explorer-tree custom-scrollbar flex-1 overflow-y-auto py-3 transition-opacity duration-200 ${isExplorerOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`} style={{ overflowX: 'hidden' }}>
                        <div className="w-full flex flex-col">
                            {[...files].sort((a, b) => (a.type === 'folder' && b.type !== 'folder' ? -1 : a.type !== 'folder' && b.type === 'folder' ? 1 : a.name.localeCompare(b.name))).map(file => (
                                <FileTreeItem
                                    key={file.id}
                                    node={file}
                                    activeFile={activePane === 'primary' ? activeFileId : (secondaryFileId || '')}
                                    onSelect={onFileSelect}
                                    onContextMenu={(e: React.MouseEvent, id: string, type: 'file' | 'folder') => setContextMenu({ x: e.clientX, y: e.clientY, fileId: id, nodeType: type })}
                                    themeConfig={chromeThemeConfig}
                                    isRenaming={renamingFileId === file.id}
                                    onRename={handleRenameFile}
                                    onDragStart={handleDragStart}
                                    onDragOver={handleDragOver}
                                    onDrop={handleDrop}
                                />
                            ))}
                        </div>
                    </div>
                    {isExplorerOpen && (<div className="focus-resize-handle focus-resize-handle-x" onMouseDown={(e) => { e.stopPropagation(); setIsResizing('explorer'); }} />)}
                </div>

                {/* Main Content */}
                <div
                    className="focus-workbench relative flex min-w-0 flex-1 flex-col"
                >
                    {activeTab === 'editor' ? (
                        <>
                            <div ref={editorsContainerRef} className="focus-editors flex min-h-0 flex-1">
                                {/* Primary Editor Pane */}
                                <div
                                    className={`focus-editor-pane group relative flex min-h-0 min-w-0 flex-col overflow-hidden ${activePane === 'primary' ? 'is-active' : ''}`}
                                    onClick={() => setActivePane('primary')}
                                    style={{
                                        flex: isSplit ? splitRatio : 1,
                                        background: currentThemeConfig.ui.panelBg,
                                        borderColor: currentThemeConfig.ui.border,
                                        borderStyle: 'solid',
                                        borderWidth: isSplit ? '0 1px 0 0' : '0px',
                                    }}
                                >
                                    <div className="focus-editor-tabbar" style={{ borderColor: currentThemeConfig.ui.border }}>
                                        <div className="flex items-center gap-2 text-sm font-bold opacity-90 tracking-tight">
                                            <FileText className="w-4 h-4" style={{ color: currentThemeConfig.ui.accent }} />
                                            {activeFile ? activeFile.name : 'No file selected'}
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <button onClick={(e) => { e.stopPropagation(); handleRunCode(activeFile); }} disabled={isRunning || !runnable || !runtime.available || !isSynced || hasPendingChanges} title={!runtime.available ? runtime.message : runnable ? 'Run' : runDisabledTitle} className="focus-run-button" style={{ backgroundColor: currentThemeConfig.ui.accent }}>
                                                {isRunning ? <span className="animate-spin">⟳</span> : <Play className="w-3 h-3 fill-current" />}
                                                Run
                                            </button>
                                            {isSplit && (
                                                <button onClick={(e) => { e.stopPropagation(); if (secondaryFileId) { setActiveFileId(secondaryFileId); setSecondaryFileId(null); } setIsSplit(false); setActivePane('primary'); }} className="p-1 hover:bg-white/10 rounded transition text-slate-400 hover:text-red-400" title="Close Pane">
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                     <div className="flex-1 relative min-h-0 overflow-hidden" style={{ backgroundColor: currentThemeConfig.ui.panelBg }}>
                                        {activeFile && activeFile.type === 'file' ? (
                                            <CodeMirrorEditor
                                                language={activeFile.language || currentLanguage}
                                                content={activeFile.content || ''}
                                                onChange={(v) => updateFileContent(v, activeFileId)}
                                                onCursorChange={handleCursorChange}
                                                fontSize={fontSize}
                                                themeExtensions={currentThemeConfig.codemirror}
                                                ytext={getYText(activeFileId)}
                                                awareness={provider?.awareness ?? undefined}
                                            />
                                        ) : (
                                            <div className="flex items-center justify-center h-full opacity-50 flex-col gap-4">
                                                <Code2 className="w-16 h-16 opacity-20" />
                                                <span className="font-medium">Select a file to start coding</span>
                                            </div>
                                             )}
                                        <PresenceStrip participants={participants} currentUserId={user?.id} surface="editor" panelColor={currentThemeConfig.ui.panelBg} />
                                     </div>
                                </div>

                                {/* Split Divider */}
                                {isSplit && (<div className="focus-resize-handle focus-split-handle" onMouseDown={(e) => { e.stopPropagation(); setIsResizing('split'); }} />)}

                                {/* Secondary Editor Pane */}
                                {isSplit && (
                                    <div
                                        className={`focus-editor-pane group relative flex min-h-0 min-w-0 flex-col overflow-hidden ${activePane === 'secondary' ? 'is-active' : ''}`}
                                        onClick={() => setActivePane('secondary')}
                                        style={{
                                            flex: 1 - splitRatio,
                                            background: currentThemeConfig.ui.panelBg,
                                            borderColor: currentThemeConfig.ui.border,
                                            borderStyle: 'solid',
                                            borderWidth: '0px',
                                        }}
                                    >
                                        <div className="focus-editor-tabbar" style={{ borderColor: currentThemeConfig.ui.border }}>
                                            <div className="flex items-center gap-2 text-sm font-bold opacity-90 tracking-tight">
                                                <FileText className="w-4 h-4" style={{ color: currentThemeConfig.ui.accent }} />
                                                {secondaryFile ? secondaryFile.name : 'No file selected'}
                                            </div>
                                            <div className="flex items-center gap-3">
                                                <button onClick={(e) => { e.stopPropagation(); handleRunCode(secondaryFile); }} disabled={isRunning || !secondaryRunnable || !runtime.available || !isSynced || hasPendingChanges} title={secondaryRunnable ? 'Run' : runDisabledTitle} className="focus-run-button" style={{ backgroundColor: currentThemeConfig.ui.accent }}>
                                                    {isRunning ? <span className="animate-spin">⟳</span> : <Play className="w-3 h-3 fill-current" />}
                                                    Run
                                                </button>
                                                <button onClick={(e) => { e.stopPropagation(); setIsSplit(false); setActivePane('primary'); setSecondaryFileId(null); }} className="p-1 hover:bg-white/10 rounded transition text-slate-400 hover:text-red-400" title="Close Pane">
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="flex-1 relative min-h-0 overflow-hidden" style={{ backgroundColor: currentThemeConfig.ui.panelBg }}>
                                            {secondaryFile && secondaryFile.type === 'file' ? (
                                                <CodeMirrorEditor
                                                    language={secondaryFile.language || currentLanguage}
                                                    content={secondaryFile.content || ''}
                                                    onChange={(v) => updateFileContent(v, secondaryFileId!)}
                                                    fontSize={fontSize}
                                                    themeExtensions={currentThemeConfig.codemirror}
                                                    ytext={secondaryFileId ? getYText(secondaryFileId) : undefined}
                                                    awareness={provider?.awareness ?? undefined}
                                                />
                                            ) : (
                                                <div className="flex items-center justify-center h-full opacity-50 flex-col gap-4">
                                                    <Code2 className="w-16 h-16 opacity-20" />
                                                    <span className="font-medium">Select a file to start coding</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Terminal Panel */}
                            <TerminalPanel
                                themeConfig={currentThemeConfig}
                                isObsidian={isObsidian}
                                isLightMode={isLightMode}
                                isSeparated={isSeparated}
                                isConsoleOpen={isConsoleOpen}
                                consoleHeight={consoleHeight}
                                terminalOutput={terminalOutput}
                                terminalFontSize={terminalFontSize}
                                onClearTerminal={() => setTerminalOutput([])}
                                onCloseConsole={() => setIsConsoleOpen(false)}
                                onStartResizing={() => setIsResizing('console')}
                            />

                            {/* Floating console open button — only shown when FAB is disabled */}
                            {!fabEnabled && (
                                <div className={`absolute bottom-5 right-5 z-50 transition duration-200 ${isConsoleOpen ? 'translate-y-3 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'}`}>
                                    <button onClick={() => setIsConsoleOpen(true)} className="focus-console-button" title="Open Output Console">
                                        <TerminalIcon className="w-5 h-5" />
                                    </button>
                                </div>
                            )}
                        </>
                    ) : (
                        <div className="focus-whiteboard relative flex-1 overflow-hidden" style={{ background: currentThemeConfig.ui.panelBg, borderColor: currentThemeConfig.ui.border }}>
                            <Suspense fallback={<div className="grid h-full place-items-center text-sm text-slate-400">Loading whiteboard...</div>}>
                                {TldrawBoard ? <TldrawBoard
                                    isDarkMode={theme !== 'Snow White'}
                                    ydoc={ydoc}
                                    isSynced={isSynced}
                                    awareness={provider?.awareness ?? null}
                                    user={user ? { id: user.id, name: user.name, avatar: user.avatar, color: myColor ?? '#8b67e8' } : null}
                                /> : <p role="status" className="p-6">Whiteboard is not enabled on this deployment. Choose Editor to continue coding.</p>}
                            </Suspense>
                            <PresenceStrip participants={participants} currentUserId={user?.id} surface="whiteboard" panelColor={currentThemeConfig.ui.panelBg} />
                        </div>
                    )}
                </div>

                {/* AI Chat Panel */}
                <AIChatPanel
                    availability={runtime.status?.capabilities?.ai}
                    themeConfig={chromeThemeConfig}
                    isOpen={isAiOpen}
                    onClose={() => setIsAiOpen(false)}
                    isSeparated={isSeparated}
                    language={currentLanguage}
                    code={activeFile?.type === 'file' ? getYText(activeFile.id).toString() : ''}
                />
            </div>

            {showStatusBar && activeTab === 'editor' && (
                <div className="focus-status-wrap absolute z-30 flex">
                    <StatusBar
                        themeConfig={currentThemeConfig}
                        language={currentLanguage}
                        cursorPosition={cursorPosition}
                        errorCount={0}
                        onToggleAI={() => setIsAiOpen(!isAiOpen)}
                        isAiOpen={isAiOpen}
                    />
                </div>
            )}

            <FABController
                fabEnabled={fabEnabled}
                fabOpen={fabOpen}
                onToggleFab={() => setFabOpen(!fabOpen)}
                panels={{
                    explorer: isExplorerOpen,
                    terminal: isConsoleOpen,
                    aiChat: isAiOpen,
                }}
                onTogglePanel={(panel) => {
                    if (panel === 'explorer') setIsExplorerOpen(!isExplorerOpen);
                    if (panel === 'terminal') setIsConsoleOpen(!isConsoleOpen);
                    if (panel === 'aiChat') setIsAiOpen(!isAiOpen);
                }}
                fabColor={fabColor}
                accentColor={currentThemeConfig.ui.accent}
                activeTab={activeTab}
                isAiOpen={isAiOpen}
            />
            {showSettings && (
                <WorkspaceSettings
                    onClose={() => setShowSettings(false)}
                    theme={theme}
                    setTheme={setTheme}
                    fontSize={fontSize}
                    setFontSize={setFontSize}
                    themeConfig={chromeThemeConfig}
                    layoutMode={layoutMode}
                    setLayoutMode={setLayoutMode}
                    minimapEnabled={minimapEnabled}
                    setMinimapEnabled={setMinimapEnabled}
                    terminalFontSize={terminalFontSize}
                    setTerminalFontSize={setTerminalFontSize}
                    executionMeta={executionMeta}
                    setExecutionMeta={setExecutionMeta}
                    showStatusBar={showStatusBar}
                    setShowStatusBar={setShowStatusBar}
                    fabEnabled={fabEnabled}
                    setFabEnabled={setFabEnabled}
                    fabColor={fabColor}
                    setFabColor={setFabColor}
                    toastSounds={toastSounds}
                    setToastSounds={setToastSounds}
                />
            )}
            {showInvite && <InviteModal onClose={() => setShowInvite(false)} themeConfig={chromeThemeConfig} roomId={roomId} />}
            {joinRequests.length > 0 && (
                <JoinApprovalModal key={joinRequests[0].userId} request={joinRequests[0]} onRespond={respondToJoinRequest} />
            )}
            {contextMenu && (
                <FileContextMenu
                    x={contextMenu.x}
                    y={contextMenu.y}
                    onClose={() => setContextMenu(null)}
                    onAction={handleFileAction}
                    themeConfig={chromeThemeConfig}
                    nodeType={contextMenu.nodeType}
                />
            )}
        </div>
    );
};
