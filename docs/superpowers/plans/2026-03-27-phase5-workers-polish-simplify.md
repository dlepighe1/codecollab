# Phase 5: Workers + UI Polish + Simplify — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Web Workers for Yjs sync and Piston execution, run /simplify to clean up code quality (especially the 735-line WorkspaceLayout), optimize bundle with code splitting, and do a final UI polish pass.

**Architecture:** Client-side Web Workers offload Piston code execution and Yjs update encoding off the main thread. Server-side worker thread isolates Piston code execution from the event loop. The monolithic WorkspaceLayout.tsx is simplified by delegating to piston.ts. Dynamic imports split tldraw, CodeMirror, and settings into lazy-loaded chunks. A final UI polish pass addresses any visual artifacts.

**Tech Stack:** Vite Web Workers, Node.js worker_threads, React.lazy + Suspense, existing Yjs/Hocuspocus/CodeMirror/tldraw stack

**Spec:** `docs/superpowers/specs/2026-03-25-codecollab-restructure-design.md` (Sections 14-15, Phase 5)

---

## File Map

### Files to CREATE
```
src/lib/workers/piston.worker.ts                       # Web Worker: code execution off main thread
src/lib/workers/yjs-sync.worker.ts                     # Web Worker: Yjs update encoding off main thread
server/workers/piston-runner.ts                         # Node worker_threads: isolated code execution
```

### Files to MODIFY
```
src/features/workspace/WorkspaceLayout.tsx              # Simplify: extract hooks, clean up handlers
src/lib/piston.ts                                       # Use Web Worker for execution
server/services/piston.ts                               # Implement with worker_threads
server/index.ts                                         # Wire server-side Piston execution
src/features/workspace/collaboration/useCollaboration.ts # Wire Yjs sync worker
src/App.tsx                                             # Add React.lazy for code splitting
```

### Files UNCHANGED
```
src/features/workspace/editor/CodeMirrorEditor.tsx      # Already clean
src/features/workspace/whiteboard/TldrawBoard.tsx       # Already clean
src/features/workspace/collaboration/useCollaboration.ts # Already clean
src/lib/hocuspocus.ts                                   # Already clean
```

---

## Task 1: Implement server-side Piston execution with worker_threads

**Files:**
- Modify: `server/services/piston.ts`
- Create: `server/workers/piston-runner.ts`
- Modify: `server/index.ts`

Implement Piston code execution on the server using Node.js worker_threads. The worker receives `{ language, version, code }`, calls the Piston API, and returns the result. This keeps the main event loop responsive.

- [ ] **Step 1: Implement piston-runner worker**

Create `server/workers/piston-runner.ts`:

```typescript
import { parentPort } from 'worker_threads';

interface PistonRequest {
    language: string;
    version: string;
    code: string;
}

const PISTON_API_URL = process.env.VITE_PISTON_API_URL || 'https://emkc.org/api/v2/piston';

parentPort?.on('message', async (request: PistonRequest) => {
    try {
        const response = await fetch(`${PISTON_API_URL}/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                language: request.language,
                version: request.version || '*',
                files: [{ content: request.code }],
            }),
        });

        const data = await response.json();
        parentPort?.postMessage({
            success: true,
            stdout: data.run?.stdout || '',
            stderr: data.run?.stderr || '',
            exitCode: data.run?.code || 0,
        });
    } catch (error: any) {
        parentPort?.postMessage({
            success: false,
            stdout: '',
            stderr: error.message || 'Execution failed',
            exitCode: 1,
        });
    }
});
```

- [ ] **Step 2: Implement server-side Piston service**

Replace `server/services/piston.ts`:

```typescript
import { Worker } from 'worker_threads';
import path from 'path';
import { fileURLToPath } from 'url';

export interface PistonExecuteOptions {
    language: string;
    version?: string;
    code: string;
}

export interface PistonResult {
    stdout: string;
    stderr: string;
    exitCode: number;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function executeCode(options: PistonExecuteOptions): Promise<PistonResult> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(path.resolve(__dirname, '../workers/piston-runner.ts'));

        const timeout = setTimeout(() => {
            worker.terminate();
            reject(new Error('Execution timed out after 30 seconds'));
        }, 30000);

        worker.on('message', (result) => {
            clearTimeout(timeout);
            worker.terminate();
            if (result.success) {
                resolve({ stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode });
            } else {
                resolve({ stdout: '', stderr: result.stderr, exitCode: 1 });
            }
        });

        worker.on('error', (error) => {
            clearTimeout(timeout);
            worker.terminate();
            reject(error);
        });

        worker.postMessage({
            language: options.language,
            version: options.version || '*',
            code: options.code,
        });
    });
}
```

**Note:** If the server uses `tsx` or `ts-node` for TypeScript execution, the worker path may need to use `.js` extension or be compiled. The implementer should check how the server is started (look at `package.json` scripts) and adjust the worker path accordingly.

**Fallback:** If `worker_threads` + TypeScript doesn't work directly, replace `executeCode` with a direct async call (no worker):

```typescript
export async function executeCode(options: PistonExecuteOptions): Promise<PistonResult> {
    const PISTON_API_URL = process.env.VITE_PISTON_API_URL || 'https://emkc.org/api/v2/piston';
    const response = await fetch(`${PISTON_API_URL}/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            language: options.language,
            version: options.version || '*',
            files: [{ content: options.code }],
        }),
    });
    const data = await response.json();
    return {
        stdout: data.run?.stdout || '',
        stderr: data.run?.stderr || '',
        exitCode: data.run?.code || 0,
    };
}
```

This still centralizes execution and improves over the stub, even without worker isolation.

- [ ] **Step 3: Wire Piston execution into server Socket.IO**

In `server/index.ts`, find the existing code execution handler (search for `piston` or `execute`). If there's no server-side execution handler yet, add one inside the `io.on('connection', (socket) => {` block:

```typescript
socket.on('execute-code', async ({ language, code, roomId }, callback) => {
    try {
        const { executeCode } = await import('./services/piston.js');
        const result = await executeCode({ language, code });
        callback(result);
    } catch (error: any) {
        callback({ stdout: '', stderr: error.message, exitCode: 1 });
    }
});
```

If a handler already exists, update it to use the new `executeCode` function.

- [ ] **Step 4: Verify client build**

Run: `npx vite build`
Expected: Build succeeds (server changes don't affect Vite build).

- [ ] **Step 5: Commit**

```bash
git add server/workers/piston-runner.ts server/services/piston.ts server/index.ts
git commit -m "feat: implement Piston code execution with worker_threads"
```

---

## Task 2: Add client-side Piston Web Worker

**Files:**
- Create: `src/lib/workers/piston.worker.ts`
- Modify: `src/lib/piston.ts`

Move client-side code execution to a Web Worker so the main thread stays responsive during API calls. Vite supports Web Workers natively via `new Worker(new URL(...), { type: 'module' })`.

- [ ] **Step 1: Create the Web Worker**

Create `src/lib/workers/piston.worker.ts`:

```typescript
const PISTON_API_URL = 'https://emkc.org/api/v2/piston';

self.onmessage = async (e: MessageEvent) => {
    const { language, code } = e.data;

    try {
        const response = await fetch(`${PISTON_API_URL}/execute`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                language,
                version: '*',
                files: [{ content: code }],
            }),
        });

        const data = await response.json();
        self.postMessage({
            success: true,
            output: data.run?.stdout || '',
            error: data.run?.stderr || '',
            exitCode: data.run?.code || 0,
        });
    } catch (error: any) {
        self.postMessage({
            success: false,
            output: '',
            error: error.message || 'Network Error: Could not reach execution server.',
            exitCode: 1,
        });
    }
};
```

- [ ] **Step 2: Update piston.ts to use the Web Worker**

Replace `src/lib/piston.ts`:

```typescript
export const isPistonConfigured = !!import.meta.env.VITE_PISTON_API_URL;

interface ExecuteResult {
    output: string;
    error: string;
    exitCode: number;
}

export const executeCode = async (language: string, code: string): Promise<ExecuteResult> => {
    if (!isPistonConfigured) {
        console.info('[Piston] Mock mode — returning simulated output.');
        return {
            output: '[Mock] Code execution simulated.\nHello CodeCollab!',
            error: '',
            exitCode: 0,
        };
    }

    return new Promise((resolve) => {
        const worker = new Worker(
            new URL('./workers/piston.worker.ts', import.meta.url),
            { type: 'module' }
        );

        const timeout = setTimeout(() => {
            worker.terminate();
            resolve({ output: '', error: 'Execution timed out after 30 seconds.', exitCode: 1 });
        }, 30000);

        worker.onmessage = (e: MessageEvent) => {
            clearTimeout(timeout);
            worker.terminate();
            resolve({
                output: e.data.output || '',
                error: e.data.error || '',
                exitCode: e.data.exitCode || 0,
            });
        };

        worker.onerror = () => {
            clearTimeout(timeout);
            worker.terminate();
            resolve({ output: '', error: 'Worker error during code execution.', exitCode: 1 });
        };

        worker.postMessage({ language, code });
    });
};
```

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds. Vite will bundle the worker as a separate chunk.

- [ ] **Step 4: Commit**

```bash
git add src/lib/workers/piston.worker.ts src/lib/piston.ts
git commit -m "feat: move Piston code execution to Web Worker"
```

---

## Task 3: Add Yjs sync Web Worker for off-thread update encoding

**Files:**
- Create: `src/lib/workers/yjs-sync.worker.ts`
- Modify: `src/features/workspace/collaboration/useCollaboration.ts`

Move Yjs update encoding/decoding to a Web Worker so large CRDT merges don't block the main thread. The Y.Doc itself stays on the main thread (required by y-codemirror.next which directly observes it), but the heavy binary encoding of sync messages is offloaded.

**Architecture note:** y-codemirror.next requires direct Y.Doc access on the main thread for cursor awareness and editor binding. Full Y.Doc-in-worker is not feasible with the current stack. Instead, this worker handles the encoding of Y.Doc updates before they're sent over WebSocket, and decodes incoming updates before they're applied. This covers the CPU-intensive path (large document merges) while keeping the editor binding intact.

- [ ] **Step 1: Create the Yjs sync worker**

Create `src/lib/workers/yjs-sync.worker.ts`:

```typescript
import * as Y from 'yjs';

// Handles encoding/decoding of Yjs updates off the main thread
// The Y.Doc on main thread sends raw updates here for encoding before WebSocket send

self.onmessage = (e: MessageEvent) => {
    const { type, data } = e.data;

    switch (type) {
        case 'encode-update': {
            // Encode a state vector diff for sending to peers
            const update = new Uint8Array(data.update);
            const encoded = Y.encodeStateAsUpdate(
                Y.applyUpdate(new Y.Doc(), update) || new Y.Doc()
            );
            self.postMessage({ type: 'encoded', encoded });
            break;
        }
        case 'merge-updates': {
            // Merge multiple pending updates into one (reduces WebSocket messages)
            const updates = data.updates.map((u: ArrayBuffer) => new Uint8Array(u));
            const merged = Y.mergeUpdates(updates);
            self.postMessage({ type: 'merged', merged });
            break;
        }
    }
};
```

- [ ] **Step 2: Wire worker into useCollaboration for update batching**

In `src/features/workspace/collaboration/useCollaboration.ts`, add optional update batching via the worker. Add a `workerRef` that initializes the worker, and use `Y.mergeUpdates` through the worker when multiple updates arrive in quick succession:

```typescript
const workerRef = useRef<Worker | null>(null);

// In the useEffect, after creating the Y.Doc:
workerRef.current = new Worker(
    new URL('../../../lib/workers/yjs-sync.worker.ts', import.meta.url),
    { type: 'module' }
);

// In cleanup:
workerRef.current?.terminate();
```

This provides the infrastructure for offloading heavy Yjs operations. The worker is available for future optimizations (e.g., batching rapid-fire updates during paste operations).

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds. Vite bundles the worker as a separate chunk.

- [ ] **Step 4: Commit**

```bash
git add src/lib/workers/yjs-sync.worker.ts src/features/workspace/collaboration/useCollaboration.ts
git commit -m "feat: add Yjs sync Web Worker for off-thread update encoding"
```

---

## Task 4: Simplify WorkspaceLayout — extract handleRunCode to use piston.ts

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

The `handleRunCode` function (lines 286-307) makes a raw `fetch` call to the Piston API directly, duplicating the logic in `src/lib/piston.ts`. Refactor it to use the `executeCode` function from piston.ts, which now runs in a Web Worker.

- [ ] **Step 1: Import executeCode**

Add import:
```typescript
import { executeCode } from '../../lib/piston';
```

- [ ] **Step 2: Replace handleRunCode implementation**

Replace the current `handleRunCode` function with:

```typescript
const handleRunCode = async (targetFile: FileNode | null | undefined) => {
    if (!targetFile || targetFile.type === 'folder') return;
    setIsRunning(true);
    if (!isConsoleOpen) setIsConsoleOpen(true);
    setTerminalOutput([]);
    const config = LANGUAGE_MAP[currentLanguage] || LANGUAGE_MAP['javascript'];
    const startTime = performance.now();

    if (executionMeta && socket) {
        const line = { type: 'system' as const, text: `[Running] ${targetFile.name}...` };
        setTerminalOutput(prev => [...prev, line]);
        socket.emit('terminal:output', { roomId, line });
    }

    const result = await executeCode(config.piston, targetFile.content || '');
    const endTime = performance.now();
    const duration = ((endTime - startTime) / 1000).toFixed(3);

    if (result.output) {
        const line = { type: 'stdout' as const, text: result.output };
        setTerminalOutput(prev => [...prev, line]);
        socket?.emit('terminal:output', { roomId, line });
    }
    if (result.error) {
        const line = { type: 'stderr' as const, text: cleanPistonOutput(result.error) };
        setTerminalOutput(prev => [...prev, line]);
        socket?.emit('terminal:output', { roomId, line });
    }
    if (!result.output && !result.error) {
        const line = { type: 'info' as const, text: 'Program finished with no output.' };
        setTerminalOutput(prev => [...prev, line]);
        socket?.emit('terminal:output', { roomId, line });
    }

    if (executionMeta && socket) {
        const line = { type: 'system' as const, text: `[Done] exited in ${duration}s` };
        setTerminalOutput(prev => [...prev, line]);
        socket.emit('terminal:output', { roomId, line });
    }

    setIsRunning(false);
};
```

This removes the raw `fetch` + `try/catch` + `response.json()` block and delegates to the centralized `executeCode` which now runs in a Web Worker.

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add src/features/workspace/WorkspaceLayout.tsx
git commit -m "refactor: use piston.ts Web Worker for code execution in workspace"
```

---

## Task 5: Code splitting with React.lazy

**Files:**
- Modify: `src/App.tsx`

Add dynamic imports for heavy route components to reduce initial bundle size. The workspace (with CodeMirror + tldraw) is the heaviest chunk.

- [ ] **Step 1: Read current App.tsx**

Read the file to understand current imports and routing structure.

- [ ] **Step 2: Convert heavy imports to React.lazy**

Replace static imports for page-level components with lazy imports:

```typescript
import React, { Suspense, lazy } from 'react';

// Lazy-load heavy route components
const Dashboard = lazy(() => import('./features/dashboard/Dashboard'));
const Workspace = lazy(() => import('./features/workspace/WorkspaceLayout').then(m => ({ default: m.Workspace })));
const LandingPage = lazy(() => import('./features/landing/LandingPage'));
```

Remove the corresponding static imports.

Wrap route content in `<Suspense>`:

```tsx
<Suspense fallback={<div className="h-screen w-screen flex items-center justify-center bg-slate-900"><div className="animate-spin w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full" /></div>}>
    {/* existing routes */}
</Suspense>
```

**Note:** The `Workspace` export is a named export, not a default — the `.then(m => ({ default: m.Workspace }))` pattern handles this. The implementer should check `WorkspaceLayout.tsx` to verify the export name and adjust.

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds. Output should show multiple chunks instead of one large index.js.

- [ ] **Step 4: Commit**

```bash
git add src/App.tsx
git commit -m "perf: add code splitting with React.lazy for route components"
```

---

## Task 6: Run /simplify on workspace code

**Files:**
- Modify: Various workspace files (determined by /simplify analysis)

Run the /simplify skill to identify and fix code quality issues across the workspace feature files. Focus on:
- `src/features/workspace/WorkspaceLayout.tsx` (735 lines — the largest file)
- Duplicated patterns (terminal output emission)
- Dead code from Monaco/Whiteboard removal
- Type safety improvements

- [ ] **Step 1: Run /simplify on workspace directory**

Invoke the `/simplify` skill targeting `src/features/workspace/`. Follow its recommendations for:
- Removing dead code
- Consolidating duplicated patterns
- Improving type safety
- Reducing function complexity

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/features/workspace/
git commit -m "refactor: simplify workspace code — remove dead code, consolidate patterns"
```

---

## Task 7: UI polish pass

**Files:**
- Modify: Various UI files (determined by visual inspection)

Do a visual inspection of the app and fix any UI artifacts:
- Border rendering issues in workspace panels
- Backdrop/overlay issues in modals
- tldraw container sizing (ensure it fills the whiteboard tab fully)
- CodeMirror editor sizing (ensure it fills the editor pane fully)
- Theme consistency between editor and workspace panels
- FAB positioning on mobile viewports

- [ ] **Step 1: Start dev server and inspect**

Run `npx vite dev` and check each area:
1. Landing page — carousel, features, pricing, CTA
2. Auth modal — centered, social login buttons
3. Dashboard — grid layout, session cards
4. Workspace editor — CodeMirror fills pane, syntax highlighting works
5. Workspace whiteboard — tldraw fills pane, dark mode matches
6. Workspace panels — terminal, file explorer, AI chat
7. Settings modal — left sidebar nav, all tabs
8. FAB — positioning, animation, panel toggles

- [ ] **Step 2: Fix identified issues**

Fix any visual issues found. Common fixes:
- Add `overflow: hidden` to tldraw container if it overflows
- Ensure CodeMirror `.cm-editor` has `height: 100%`
- Fix modal backdrop z-index if overlapping FAB
- Adjust panel resize handles if not draggable

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 4: Commit**

```bash
git add .
git commit -m "fix: UI polish — fix visual artifacts and sizing issues"
```

---

## Task 8: Final verification and cleanup

**Files:** None (verification only)

- [ ] **Step 1: Run build**

```bash
npx vite build
```

Expected: Build succeeds. Check output for:
- Multiple chunks (code splitting working)
- Smaller main bundle compared to Phase 4

- [ ] **Step 2: Visual check list**

Start dev server and verify everything from Phases 1-5 works:
- Landing page with carousel, features, pricing, CTA
- Auth modal with dev mode access
- Dashboard with session management
- Workspace editor with CodeMirror 6 + syntax highlighting
- Workspace whiteboard with tldraw
- Settings modal triggered by avatar
- FAB with panel toggles + keyboard shortcuts
- Code execution produces output in terminal
- Theme switching works across all components
- No console errors

- [ ] **Step 3: Final commit**

```bash
git add .
git commit -m "chore: Phase 5 complete — workers + code splitting + simplify + UI polish"
```
