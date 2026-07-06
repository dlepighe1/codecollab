# Phase 4: CodeMirror + tldraw + Hocuspocus — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Monaco editor with CodeMirror 6, replace custom canvas whiteboard with tldraw, and wire Yjs+Hocuspocus CRDT collaboration for real-time sync.

**Architecture:** CodeMirror 6 replaces Monaco for all editor instances (primary + secondary split pane). tldraw replaces the custom HTML5 Canvas whiteboard. Yjs documents manage shared state (file contents via Y.Text, bound to CodeMirror with y-codemirror.next). HocuspocusProvider connects to the server for cross-client sync; when no server URL is configured, a local Yjs doc provides single-tab editing. Socket.IO is retained for non-document events (terminal, presence, kick/join).

**Tech Stack:** CodeMirror 6, @codemirror/lang-{javascript,python,java,cpp}, @codemirror/theme-one-dark, tldraw v4, Yjs, y-codemirror.next, @hocuspocus/provider, @hocuspocus/server

**Spec:** `docs/superpowers/specs/2026-03-25-codecollab-restructure-design.md` (Sections 4, 13, 14)

---

## File Map

### Files to CREATE
```
src/features/workspace/editor/CodeMirrorEditor.tsx    # CM6 editor component with language/theme support
src/features/workspace/whiteboard/TldrawBoard.tsx      # tldraw whiteboard wrapper (replaces existing placeholder)
src/features/workspace/collaboration/useCollaboration.ts # Hook: creates Yjs doc + HocuspocusProvider per room
src/features/workspace/collaboration/awareness.ts       # Awareness cursor extension for CM6
```

### Files to MODIFY
```
src/constants/languages.ts                              # Add CodeMirror language extension mapping
src/constants/themes.ts                                 # Add CodeMirror theme config alongside Monaco
src/features/workspace/WorkspaceLayout.tsx              # Replace Monaco with CM6, Whiteboard with tldraw, wire Yjs
src/lib/hocuspocus.ts                                   # Initialize HocuspocusProvider factory with fallback
server/index.ts                                         # Mount Hocuspocus server at /collaboration
```

### Files UNCHANGED
```
src/features/workspace/panels/*.tsx                     # Terminal, AI, FileExplorer panels stay as-is
src/features/workspace/settings/WorkspaceSettings.tsx   # Settings unchanged
src/features/workspace/FABController.tsx                # FAB unchanged
src/stores/EventSocketContext.tsx                        # Socket.IO retained for non-doc events
```

---

## Task 1: Add CodeMirror language extensions to constants

**Files:**
- Modify: `src/constants/languages.ts`

Add a `codemirror` field to each language entry that returns the CM6 language extension function. Go has no CM6 package installed, so it falls back to an empty array (plain text mode).

- [ ] **Step 1: Update LANGUAGE_MAP with CM6 language functions**

Replace the entire file with:

```typescript
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import type { Extension } from '@codemirror/state';

export const LANGUAGE_MAP: Record<string, {
    ext: string;
    piston: string;
    monaco: string;
    codemirror: () => Extension[];
    defaultContent: string;
}> = {
    'javascript': {
        ext: 'js', piston: 'javascript', monaco: 'javascript',
        codemirror: () => [javascript()],
        defaultContent: 'console.log("Hello CodeCollab!");'
    },
    'typescript': {
        ext: 'ts', piston: 'typescript', monaco: 'typescript',
        codemirror: () => [javascript({ typescript: true })],
        defaultContent: 'const msg: string = "Hello CodeCollab!";\nconsole.log(msg);'
    },
    'python': {
        ext: 'py', piston: 'python', monaco: 'python',
        codemirror: () => [python()],
        defaultContent: 'print("Hello CodeCollab!")'
    },
    'java': {
        ext: 'java', piston: 'java', monaco: 'java',
        codemirror: () => [java()],
        defaultContent: 'public class Main {\n\tpublic static void main(String[] args) {\n\t\tSystem.out.println("Hello CodeCollab!");\n\t}\n}'
    },
    'cpp': {
        ext: 'cpp', piston: 'c++', monaco: 'cpp',
        codemirror: () => [cpp()],
        defaultContent: '#include <iostream>\n\nint main() {\n\tstd::cout << "Hello CodeCollab!" << std::endl;\n\treturn 0;\n}'
    },
    'go': {
        ext: 'go', piston: 'go', monaco: 'go',
        codemirror: () => [],
        defaultContent: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello CodeCollab!")\n}'
    }
};
```

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds. The `monaco` field is still used by existing code until Task 4 swaps it out.

- [ ] **Step 3: Commit**

```bash
git add src/constants/languages.ts
git commit -m "feat: add CodeMirror 6 language extensions to LANGUAGE_MAP"
```

---

## Task 2: Add CodeMirror theme config to themes

**Files:**
- Modify: `src/constants/themes.ts`

Add a `codemirror` field to each workspace theme config. CM6 themes are created via `EditorView.theme()` with CSS-like styles. For standard dark themes, we use `oneDark` from `@codemirror/theme-one-dark`. For custom themes (Cyberpunk, Nebula, Obsidian), we create custom CM6 themes. Snow White uses the default light theme (empty array).

- [ ] **Step 1: Add CM6 theme config to WORKSPACE_THEME_CONFIG**

Add these imports at the top of the file:

```typescript
import { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { oneDark } from '@codemirror/theme-one-dark';
```

Update the type definition to include `codemirror`:

```typescript
export const WORKSPACE_THEME_CONFIG: Record<WorkspaceTheme, {
    name: string;
    monaco: any;
    codemirror: Extension[];
    ui: {
        bg: string,
        sidebar: string,
        header: string,
        border: string,
        text: string,
        accent: string,
        secondaryAccent: string,
        glass: string,
        menuBg: string,
        panelBg: string
    }
}>
```

Add `codemirror` field to each theme:

**Default:** `codemirror: [oneDark]`

**Ocean:** `codemirror: [oneDark]`

**Obsidian Black:**
```typescript
codemirror: [
    oneDark,
    EditorView.theme({
        '&': { backgroundColor: '#000000' },
        '.cm-gutters': { backgroundColor: '#000000', borderRight: '1px solid #262626' },
    }, { dark: true }),
]
```

**Snow White:** `codemirror: []` (CM6 default light theme)

**Cyberpunk:**
```typescript
codemirror: [
    oneDark,
    EditorView.theme({
        '&': { backgroundColor: '#0b0c15' },
        '.cm-gutters': { backgroundColor: '#0b0c15', borderRight: '1px solid #2a2c3f' },
        '.cm-cursor': { borderLeftColor: '#ff79c6' },
        '.cm-activeLine': { backgroundColor: '#1f2130' },
    }, { dark: true }),
]
```

**Nebula:**
```typescript
codemirror: [
    oneDark,
    EditorView.theme({
        '&': { backgroundColor: '#0f0c29' },
        '.cm-gutters': { backgroundColor: '#0f0c29', borderRight: '1px solid #4c1d95' },
    }, { dark: true }),
]
```

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/constants/themes.ts
git commit -m "feat: add CodeMirror 6 theme config to workspace themes"
```

---

## Task 3: Build CodeMirrorEditor component

**Files:**
- Modify: `src/features/workspace/editor/CodeMirrorEditor.tsx` (replace placeholder)

Build the CodeMirror 6 editor component. It must support: language extensions, workspace themes, configurable font size, onChange callback, cursor position tracking, and external content updates.

- [ ] **Step 1: Implement CodeMirrorEditor**

Replace the placeholder file with the full implementation:

```tsx
import React, { useRef, useEffect } from 'react';
import { EditorState, Extension, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, indentOnInput, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { LANGUAGE_MAP } from '../../../constants/languages';

interface CodeMirrorEditorProps {
    language: string;
    content: string;
    onChange: (value: string) => void;
    onCursorChange?: (pos: { lineNumber: number; column: number }) => void;
    fontSize?: number;
    themeExtensions?: Extension[];
    extraExtensions?: Extension[];
}

const CodeMirrorEditor: React.FC<CodeMirrorEditorProps> = ({
    language,
    content,
    onChange,
    onCursorChange,
    fontSize = 14,
    themeExtensions = [],
    extraExtensions = [],
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const onChangeRef = useRef(onChange);
    const onCursorChangeRef = useRef(onCursorChange);
    const fontCompartment = useRef(new Compartment());
    const themeCompartment = useRef(new Compartment());

    // Keep refs in sync
    useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
    useEffect(() => { onCursorChangeRef.current = onCursorChange; }, [onCursorChange]);

    const makeFontTheme = (size: number) => EditorView.theme({
        '.cm-content': { fontFamily: "'Fira Code', monospace", fontSize: `${size}px` },
        '.cm-gutters': { fontFamily: "'Fira Code', monospace", fontSize: `${size}px` },
        '&': { height: '100%' },
        '.cm-scroller': { overflow: 'auto' },
    });

    // Create editor on mount or when language changes
    useEffect(() => {
        if (!containerRef.current) return;

        const langConfig = LANGUAGE_MAP[language];
        const langExtensions = langConfig ? langConfig.codemirror() : [];

        const updateListener = EditorView.updateListener.of((update) => {
            if (update.docChanged) {
                onChangeRef.current(update.state.doc.toString());
            }
            if (update.selectionSet && onCursorChangeRef.current) {
                const pos = update.state.selection.main.head;
                const line = update.state.doc.lineAt(pos);
                onCursorChangeRef.current({
                    lineNumber: line.number,
                    column: pos - line.from + 1,
                });
            }
        });

        const state = EditorState.create({
            doc: content,
            extensions: [
                lineNumbers(),
                highlightActiveLine(),
                highlightActiveLineGutter(),
                history(),
                bracketMatching(),
                closeBrackets(),
                indentOnInput(),
                syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
                keymap.of([...defaultKeymap, ...historyKeymap, ...closeBracketsKeymap]),
                ...langExtensions,
                themeCompartment.current.of(themeExtensions),
                fontCompartment.current.of(makeFontTheme(fontSize)),
                updateListener,
                ...extraExtensions,
            ],
        });

        const view = new EditorView({ state, parent: containerRef.current });
        viewRef.current = view;

        return () => { view.destroy(); viewRef.current = null; };
    }, [language]); // Recreate only when language changes

    // Sync content from external updates (e.g., switching active file)
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        const currentContent = view.state.doc.toString();
        if (currentContent !== content) {
            view.dispatch({
                changes: { from: 0, to: currentContent.length, insert: content },
            });
        }
    }, [content]);

    // Update font size dynamically via compartment
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
            effects: fontCompartment.current.reconfigure(makeFontTheme(fontSize)),
        });
    }, [fontSize]);

    // Update theme dynamically via compartment
    useEffect(() => {
        const view = viewRef.current;
        if (!view) return;
        view.dispatch({
            effects: themeCompartment.current.reconfigure(themeExtensions),
        });
    }, [themeExtensions]);

    return (
        <div ref={containerRef} className="h-full w-full overflow-hidden" />
    );
};

export default CodeMirrorEditor;
```

CM6 `Compartment` enables dynamic reconfiguration of font size and theme without recreating the editor. The `fontCompartment` and `themeCompartment` refs wrap these extensions so they can be swapped at runtime via `compartment.reconfigure()`.

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/features/workspace/editor/CodeMirrorEditor.tsx
git commit -m "feat: implement CodeMirror 6 editor component with language/theme support"
```

---

## Task 4: Build TldrawBoard component

**Files:**
- Modify: `src/features/workspace/whiteboard/TldrawBoard.tsx` (replace placeholder)

Build the tldraw whiteboard wrapper. tldraw v4 renders an infinite canvas with built-in tools. We pass dark mode based on the workspace theme and handle the tldraw CSS import.

- [ ] **Step 1: Implement TldrawBoard**

Replace the placeholder file:

```tsx
import React, { useEffect } from 'react';
import { Tldraw, useEditor } from '@tldraw/tldraw';
import '@tldraw/tldraw/tldraw.css';

interface TldrawBoardProps {
    isDarkMode: boolean;
}

const TldrawBoard: React.FC<TldrawBoardProps> = ({ isDarkMode }) => {
    return (
        <div className="h-full w-full relative" style={{ position: 'relative' }}>
            <Tldraw
                options={{ maxPages: 1 }}
            >
                <SetDarkMode isDarkMode={isDarkMode} />
            </Tldraw>
        </div>
    );
};

/**
 * Inner component that accesses tldraw's editor context to set dark mode.
 * Must be rendered inside <Tldraw> to access the editor.
 */
function SetDarkMode({ isDarkMode }: { isDarkMode: boolean }) {
    const editor = useEditor();

    useEffect(() => {
        editor.user.updateUserPreferences({ isDarkMode });
    }, [editor, isDarkMode]);

    return null;
}

export default TldrawBoard;
```

**Important:** tldraw v4 API may differ. If `useEditor` or `updateUserPreferences` is not available, adjust:
- Try wrapping with CSS class `tl-theme__dark` / `tl-theme__light` on the wrapper div
- Or use the `user` prop: `<Tldraw user={{ isDarkMode }}>`
- If `options={{ maxPages: 1 }}` fails, remove it — tldraw handles pagination internally

The implementer should check tldraw v4 exports (`grep 'export' node_modules/@tldraw/tldraw/dist/index.d.ts | head -50`) and adjust. The key requirement is: tldraw renders, respects dark/light mode from workspace theme.

**Note:** tldraw Yjs whiteboard sync requires `@tldraw/sync` (not currently installed). Whiteboard collaboration is deferred to Phase 5. For now, tldraw operates as a standalone local whiteboard.

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds. If tldraw API differs, adjust imports until build passes.

- [ ] **Step 3: Commit**

```bash
git add src/features/workspace/whiteboard/TldrawBoard.tsx
git commit -m "feat: implement tldraw whiteboard component with dark mode support"
```

---

## Task 5: Replace Monaco with CodeMirrorEditor in WorkspaceLayout

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

This is the biggest integration task. We must:
1. Remove Monaco imports and `useMonaco` hook
2. Replace both `<Editor>` instances (primary + secondary pane) with `<CodeMirrorEditor>`
3. Remove Monaco theme setup `useEffect`
4. Remove Monaco remote cursor decorations (CSS injection + `deltaDecorations`)
5. Update cursor position tracking to use CM6's callback

- [ ] **Step 1: Update imports**

Remove these imports:
```typescript
import Editor, { useMonaco } from '@monaco-editor/react';
```

Add this import:
```typescript
import CodeMirrorEditor from './editor/CodeMirrorEditor';
```

- [ ] **Step 2: Remove `useMonaco` hook and Monaco theme useEffect**

Remove:
```typescript
const monaco = useMonaco();
```

Remove the Monaco theme setup `useEffect` (currently around line 312):
```typescript
useEffect(() => { if (monaco) { const themeConfig = WORKSPACE_THEME_CONFIG[theme].monaco; if (typeof themeConfig === 'string') { monaco.editor.setTheme(themeConfig); } else { monaco.editor.defineTheme('custom-theme', themeConfig); monaco.editor.setTheme('custom-theme'); } } }, [theme, monaco]);
```

- [ ] **Step 3: Remove Monaco remote cursor decorations**

Remove the `useEffect` that injects CSS and applies Monaco `deltaDecorations` for remote cursors (the one that starts with `const styleId = 'remote-cursor-styles'` and ends with `}, [remoteCursors, activeFileId, monaco]`). This is around lines 290-308.

Also remove the `editorRef` usage for `handleEditorDidMount` — the entire function:
```typescript
const handleEditorDidMount = (editor: any) => {
    editorRef.current = editor;
    editor.onDidChangeCursorPosition((e: any) => {
        setCursorPosition({ lineNumber: e.position.lineNumber, column: e.position.column });
        if (socket) socket.emit('cursor:move-editor', { roomId, cursor: { userId: user?.id, userName: user?.name, color: getUserColor(user?.id || ''), fileId: activeFileId, position: e.position, activeTab: 'editor' } });
    });
};
```

Replace it with a CM6 cursor change handler:
```typescript
const handleCursorChange = (pos: { lineNumber: number; column: number }) => {
    setCursorPosition(pos);
    if (socket) socket.emit('cursor:move-editor', { roomId, cursor: { userId: user?.id, userName: user?.name, color: getUserColor(user?.id || ''), fileId: activeFileId, position: pos, activeTab: 'editor' } });
};
```

- [ ] **Step 4: Remove follow-user editorRef usage**

Search for `editorRef.current.revealPositionInCenter` and `editorRef.current.setPosition` in the file. These are part of the "follow user" feature that uses Monaco's API. Remove the entire block that calls these methods (it's inside a `handleFollow` or socket event handler). Since CM6 does not have a direct `revealPositionInCenter` equivalent, remove the follow-cursor-to-position logic for now. The `editorRef` itself can be removed if it has no other usages after this cleanup.

Also remove the `const editorRef = useRef<any>(null);` declaration if it's no longer referenced anywhere.

- [ ] **Step 5: Replace primary editor `<Editor>` with `<CodeMirrorEditor>`**

Find the primary `<Editor>` block (inside `{activeFile && activeFile.type === 'file' ? (` around line 612). Replace:

```tsx
<Editor
    height="100%"
    language={activeFile.language}
    theme={typeof WORKSPACE_THEME_CONFIG[theme].monaco === 'string' ? WORKSPACE_THEME_CONFIG[theme].monaco : 'custom-theme'}
    value={activeFile.content}
    onChange={(v) => updateFileContent(v, activeFileId)}
    onMount={handleEditorDidMount}
    loading={<div className="h-full w-full flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin opacity-60" style={{ color: currentThemeConfig.ui.accent }} /></div>}
    options={{ fontSize: fontSize, minimap: { enabled: minimapEnabled }, padding: { top: 16 }, fontFamily: "'Fira Code', monospace", smoothScrolling: true, automaticLayout: true, fixedOverflowWidgets: true }}
/>
```

With:

```tsx
<CodeMirrorEditor
    language={activeFile.language || currentLanguage}
    content={activeFile.content || ''}
    onChange={(v) => updateFileContent(v, activeFileId)}
    onCursorChange={handleCursorChange}
    fontSize={fontSize}
    themeExtensions={currentThemeConfig.codemirror}
/>
```

- [ ] **Step 6: Replace secondary editor `<Editor>` with `<CodeMirrorEditor>`**

Find the secondary `<Editor>` block (inside the split pane, around line 666). Replace:

```tsx
<Editor
    height="100%"
    language={secondaryFile.language}
    theme={typeof WORKSPACE_THEME_CONFIG[theme].monaco === 'string' ? WORKSPACE_THEME_CONFIG[theme].monaco : 'custom-theme'}
    value={secondaryFile.content}
    onChange={(v) => updateFileContent(v, secondaryFileId!)}
    loading={<div className="h-full w-full flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin opacity-60" style={{ color: currentThemeConfig.ui.accent }} /></div>}
    options={{ fontSize: fontSize, minimap: { enabled: minimapEnabled }, padding: { top: 16 }, fontFamily: "'Fira Code', monospace", smoothScrolling: true, automaticLayout: true, fixedOverflowWidgets: true }}
/>
```

With:

```tsx
<CodeMirrorEditor
    language={secondaryFile.language || currentLanguage}
    content={secondaryFile.content || ''}
    onChange={(v) => updateFileContent(v, secondaryFileId!)}
    fontSize={fontSize}
    themeExtensions={currentThemeConfig.codemirror}
/>
```

- [ ] **Step 7: Verify build**

Run: `npx vite build`
Expected: Build succeeds. Monaco is no longer imported.

- [ ] **Step 8: Commit**

```bash
git add src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat: replace Monaco editor with CodeMirror 6 in workspace"
```

---

## Task 6: Replace Whiteboard with TldrawBoard in WorkspaceLayout

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

Replace the custom `<Whiteboard>` component with `<TldrawBoard>`. Remove old whiteboard-specific state and socket events.

- [ ] **Step 1: Update imports**

Remove:
```typescript
import Whiteboard from './components/Whiteboard';
```

Add:
```typescript
import TldrawBoard from './whiteboard/TldrawBoard';
```

- [ ] **Step 2: Remove old whiteboard state and refs**

Remove these state/refs that are only used by the old Whiteboard component:
```typescript
const whiteboardRef = useRef<WBElement[]>([]);
const [initialWhiteboard, setInitialWhiteboard] = useState<WBElement[]>([]);
```

Also remove the `WBElement` interface at the top of the file (around line 29-37) if it's only used for whiteboard:
```typescript
interface WBElement {
    id: string;
    type: string;
    x: number;
    y: number;
    points?: { x: number, y: number }[];
    color: string;
    strokeWidth: number;
}
```

Remove the localStorage save interval for whiteboard elements (look for `whiteboardRef` usage in useEffects).

Remove `whiteboard:update` and `whiteboard:draw` socket event handlers and emitters if present. tldraw manages its own state — Socket.IO whiteboard events are no longer needed. (Whiteboard collaboration via Yjs is deferred to Phase 5 when `@tldraw/sync` is added.)

- [ ] **Step 3: Replace `<Whiteboard>` render with `<TldrawBoard>`**

Find where `<Whiteboard>` is rendered (it's inside the `activeTab === 'whiteboard'` conditional). Replace the old `<Whiteboard>` component call with:

```tsx
<TldrawBoard isDarkMode={theme !== 'Snow White'} />
```

The tldraw component manages its own state internally — no need to pass socket, elements, or onUpdate.

- [ ] **Step 4: Verify build**

Run: `npx vite build`
Expected: Build succeeds. Old Whiteboard component is no longer imported.

- [ ] **Step 5: Commit**

```bash
git add src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat: replace custom canvas whiteboard with tldraw"
```

---

## Task 7: Set up Yjs + Hocuspocus collaboration provider

**Files:**
- Modify: `src/lib/hocuspocus.ts`
- Create: `src/features/workspace/collaboration/useCollaboration.ts`

Set up the Yjs document and HocuspocusProvider. When `VITE_HOCUSPOCUS_URL` is configured, create a HocuspocusProvider for server sync. When not configured, use a standalone Yjs doc (local-only).

- [ ] **Step 1: Update hocuspocus.ts**

Replace the stub with:

```typescript
export const HOCUSPOCUS_URL = import.meta.env.VITE_HOCUSPOCUS_URL as string | undefined;
export const isHocuspocusConfigured = !!HOCUSPOCUS_URL;

if (!isHocuspocusConfigured) {
    console.warn('[Hocuspocus] No server URL configured — collaboration will use local Yjs only.');
}
```

- [ ] **Step 2: Create useCollaboration hook**

Create `src/features/workspace/collaboration/useCollaboration.ts`:

```typescript
import { useEffect, useRef, useState } from 'react';
import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { HOCUSPOCUS_URL, isHocuspocusConfigured } from '../../../lib/hocuspocus';

interface CollaborationState {
    ydoc: Y.Doc;
    provider: HocuspocusProvider | null;
    isConnected: boolean;
}

export function useCollaboration(roomId: string, userName: string): CollaborationState {
    const ydocRef = useRef<Y.Doc>(new Y.Doc());
    const providerRef = useRef<HocuspocusProvider | null>(null);
    const [isConnected, setIsConnected] = useState(false);

    // Set up provider on mount, destroy on unmount
    useEffect(() => {
        const ydoc = ydocRef.current;
        let provider: HocuspocusProvider | null = null;

        if (isHocuspocusConfigured && HOCUSPOCUS_URL) {
            provider = new HocuspocusProvider({
                url: HOCUSPOCUS_URL,
                name: roomId,
                document: ydoc,
                onConnect: () => setIsConnected(true),
                onDisconnect: () => setIsConnected(false),
            });
            providerRef.current = provider;
        } else {
            // Local-only mode — Yjs doc works without a provider
            setIsConnected(true);
        }

        return () => {
            provider?.destroy();
            ydoc.destroy();
            ydocRef.current = new Y.Doc(); // Reset for potential remount
            providerRef.current = null;
            setIsConnected(false);
        };
    }, [roomId, userName]);

    return {
        ydoc: ydocRef.current,
        provider: providerRef.current,
        isConnected,
    };
}
```

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/lib/hocuspocus.ts src/features/workspace/collaboration/useCollaboration.ts
git commit -m "feat: set up Yjs document + HocuspocusProvider with local fallback"
```

---

## Task 8: Set up Hocuspocus server middleware

**Files:**
- Modify: `server/index.ts`

Mount the Hocuspocus server as middleware on the Express HTTP server, handling WebSocket upgrades at the `/collaboration` path.

- [ ] **Step 1: Add Hocuspocus server to Express**

Add these imports at the top of `server/index.ts`:

```typescript
import { Hocuspocus } from '@hocuspocus/server';
import { WebSocketServer } from 'ws';
```

After the `const io = new Server(...)` block (around line 17), add:

```typescript
// --- HOCUSPOCUS COLLABORATION SERVER ---
const hocuspocus = new Hocuspocus({
    onConnect: async ({ documentName }) => {
        console.log(`[Hocuspocus] Client connected to document: ${documentName}`);
    },
    onDisconnect: async ({ documentName }) => {
        console.log(`[Hocuspocus] Client disconnected from document: ${documentName}`);
    },
});

// Create a ws.WebSocketServer to handle the upgrade, then pass to Hocuspocus
const collabWss = new WebSocketServer({ noServer: true });

collabWss.on('connection', (ws, request) => {
    hocuspocus.handleConnection(ws, request);
});

server.on('upgrade', (request, socket, head) => {
    if (request.url?.startsWith('/collaboration')) {
        collabWss.handleUpgrade(request, socket, head, (ws) => {
            collabWss.emit('connection', ws, request);
        });
    }
    // Socket.IO handles its own upgrades on the default path automatically
});
```

**Note:** The Hocuspocus class exposes `handleConnection(ws, request)`, not `handleUpgrade`. We use a bare `WebSocketServer` with `noServer: true` to perform the HTTP→WS upgrade, then pass the resulting WebSocket to Hocuspocus. Socket.IO handles its own upgrades internally and ignores the `/collaboration` path.

- [ ] **Step 2: Verify server starts**

Run: `node server/index.ts` (or however the server is started)
Expected: Server starts without errors, logs "[Hocuspocus]" setup messages.

If the server uses TypeScript and needs compilation, check the existing server start script.

- [ ] **Step 3: Commit**

```bash
git add server/index.ts
git commit -m "feat: mount Hocuspocus collaboration server on Express"
```

---

## Task 9: Wire Yjs into CodeMirror editor

**Files:**
- Modify: `src/features/workspace/editor/CodeMirrorEditor.tsx`
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

Connect CodeMirror to Yjs via `y-codemirror.next` for real-time text sync. The `yCollab` extension from `y-codemirror.next` takes a `Y.Text` instance and an awareness protocol, then handles all syncing automatically.

- [ ] **Step 1: Add Yjs extension support to CodeMirrorEditor**

Add an optional `ytext` prop to `CodeMirrorEditorProps`:

```typescript
import { yCollab } from 'y-codemirror.next';
import type { Text as YText } from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
```

Add to props interface:
```typescript
ytext?: YText;
awareness?: Awareness;
```

In the editor creation `useEffect`, when `ytext` is provided, add the yCollab extension and skip the manual `updateListener` (since Yjs manages the document):

Update the editor creation `useEffect` to conditionally add yCollab or the local updateListener. The key change is adding the `yCollab` extension and skipping local content management when `ytext` is provided. The Compartment pattern from Task 3 must be preserved:

```typescript
const extensions: Extension[] = [
    lineNumbers(),
    highlightActiveLine(),
    highlightActiveLineGutter(),
    history(),
    bracketMatching(),
    closeBrackets(),
    indentOnInput(),
    syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
    keymap.of([...defaultKeymap, ...historyKeymap, ...closeBracketsKeymap]),
    ...langExtensions,
    themeCompartment.current.of(themeExtensions),
    fontCompartment.current.of(makeFontTheme(fontSize)),
    ...extraExtensions,
];

if (ytext) {
    // Yjs-managed document: yCollab handles content sync + remote cursors
    extensions.push(yCollab(ytext, awareness || null));
} else {
    // Standalone mode: use local content + onChange
    extensions.push(updateListener);
}

const state = EditorState.create({
    doc: ytext ? undefined : content,
    extensions,
});
```

When `ytext` is provided, the initial doc content comes from the Y.Text instance, not from the `content` prop. The `content` and `onChange` props are ignored in Yjs mode.

Also skip the external content sync `useEffect` when `ytext` is provided (Yjs handles it):

```typescript
useEffect(() => {
    if (ytext) return; // Yjs manages content
    const view = viewRef.current;
    if (!view) return;
    const currentContent = view.state.doc.toString();
    if (currentContent !== content) {
        view.dispatch({
            changes: { from: 0, to: currentContent.length, insert: content },
        });
    }
}, [content, ytext]);
```

- [ ] **Step 2: Remove Socket.IO document collaboration events**

In `WorkspaceLayout.tsx`, remove the Socket.IO events that Yjs now replaces:

1. In `updateFileContent`, remove the `socket.emit('file:update', ...)` line — Yjs handles content sync now:
```typescript
// REMOVE this line from updateFileContent:
if (socket) socket.emit('file:update', { roomId, fileId, content: value });
```

2. Remove the `socket.on('file:update', ...)` listener and its `.off` cleanup from the socket useEffect. Yjs handles incoming content changes.

3. In `handleCursorChange`, remove the `socket.emit('cursor:move-editor', ...)` call — awareness protocol handles cursors:
```typescript
// Change handleCursorChange to just track local cursor:
const handleCursorChange = (pos: { lineNumber: number; column: number }) => {
    setCursorPosition(pos);
};
```

4. Remove the `socket.on('cursor:editor', ...)` listener — remote cursors come from Yjs awareness now.

**Keep** all non-document Socket.IO events: `terminal:output`, `user:joined`, `user:left`, `user:kicked`, `user:presence-update`, `user:status-change`, `room-state`, `file:create`, `file:delete`, `file:rename`, `file:move` (file tree mutations still use Socket.IO for now — only content sync moves to Yjs).

- [ ] **Step 3: Wire Yjs into WorkspaceLayout**

In `WorkspaceLayout.tsx`, import and use the collaboration hook:

```typescript
import { useCollaboration } from './collaboration/useCollaboration';
```

After the existing state declarations, add:

```typescript
const { ydoc, provider } = useCollaboration(roomId, user?.name || 'Anonymous');
```

Create a helper to get or create a Y.Text for a given file:

```typescript
const getYText = (fileId: string) => ydoc.getText(`file:${fileId}`);
```

When rendering `<CodeMirrorEditor>` for the primary editor, pass the Yjs text:

```tsx
<CodeMirrorEditor
    language={activeFile.language || currentLanguage}
    content={activeFile.content || ''}
    onChange={(v) => updateFileContent(v, activeFileId)}
    onCursorChange={handleCursorChange}
    fontSize={fontSize}
    themeExtensions={currentThemeConfig.codemirror}
    ytext={getYText(activeFileId)}
    awareness={provider?.awareness}
/>
```

Same for the secondary editor:

```tsx
<CodeMirrorEditor
    language={secondaryFile.language || currentLanguage}
    content={secondaryFile.content || ''}
    onChange={(v) => updateFileContent(v, secondaryFileId!)}
    fontSize={fontSize}
    themeExtensions={currentThemeConfig.codemirror}
    ytext={secondaryFileId ? getYText(secondaryFileId) : undefined}
    awareness={provider?.awareness}
/>
```

**Note:** When in local-only mode (no Hocuspocus), `provider` is null so `awareness` will be `undefined`. The yCollab extension handles `null` awareness gracefully (no remote cursors shown).

- [ ] **Step 4: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/features/workspace/editor/CodeMirrorEditor.tsx src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat: wire Yjs collaboration into CodeMirror editor, remove Socket.IO doc events"
```

---

## Task 10: Final verification and cleanup

**Files:** None (verification only)

- [ ] **Step 1: Run build**

```bash
npx vite build
```

Expected: Build succeeds with no errors.

- [ ] **Step 2: Visual check list**

Start dev server and verify:
- Workspace editor: CodeMirror 6 renders with syntax highlighting
- Workspace editor: typing updates file content
- Workspace editor: cursor position shows in status bar
- Workspace editor: theme changes apply (Default, Obsidian, Snow White, Cyberpunk, Nebula, Ocean)
- Workspace editor: font size changes apply from workspace settings
- Workspace editor: split pane works with secondary CM6 editor
- Workspace whiteboard: tldraw renders with drawing tools
- Workspace whiteboard: dark/light mode matches workspace theme
- Workspace whiteboard: switching between Editor and Whiteboard tabs works
- No Monaco-related errors in console
- FAB, keyboard shortcuts, settings modal all still work (no regressions)

- [ ] **Step 3: Final commit**

```bash
git add .
git commit -m "chore: Phase 4 complete — CodeMirror 6 + tldraw + Hocuspocus collaboration"
```
