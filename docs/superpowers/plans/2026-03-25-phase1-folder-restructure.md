# Phase 1: Folder Restructure + Env Setup — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reorganize the flat codebase into a hybrid monorepo structure with feature isolation, set up environment variables for all services, create service client scaffolding with mock fallbacks, and install new dependencies — all while keeping the app functional.

**Architecture:** Move existing source files from the project root into `src/` with feature-based grouping (`src/features/auth/`, `src/features/workspace/`, etc.) and shared utilities (`src/components/`, `src/hooks/`, `src/lib/`, `src/types/`, `src/constants/`). The server code moves from `server.js` to `server/index.ts`. Each service gets a client file in `src/lib/` with a mock fallback when env vars are missing.

**Tech Stack:** React 19, Vite 6, TypeScript 5.8, @clerk/clerk-react, @supabase/supabase-js, @upstash/redis, @hocuspocus/provider, @hocuspocus/server, @tldraw/tldraw, codemirror, y-codemirror.next, yjs

**Spec:** `docs/superpowers/specs/2026-03-25-codecollab-restructure-design.md`

---

## File Map

### Files to CREATE (new structure)

```
src/
  main.tsx                              # New entry point (moves from index.tsx)
  App.tsx                               # Moves from ./App.tsx
  components/
    ui/
      Modal.tsx                         # Reusable modal wrapper (extracted pattern)
      Layout.tsx                        # Moves from components/ui/Layout.tsx
  features/
    auth/
      hooks/
        useAuth.ts                      # Moves from contexts/AuthContext.tsx (hook export)
      AuthContext.tsx                    # Moves from contexts/AuthContext.tsx (provider)
    workspace/
      WorkspaceLayout.tsx               # Moves from components/workspace/WorkspaceLayout.tsx (main export)
      panels/
        FileExplorer.tsx                # Extracted from WorkspaceLayout.tsx (FileTreeItem, FileContextMenu, FilePlusIcon)
        TerminalPanel.tsx               # Extracted from WorkspaceLayout.tsx (terminal section in Workspace)
        AIChatPanel.tsx                 # Extracted from WorkspaceLayout.tsx (AIChatPanel component)
      editor/
        CodeMirrorEditor.tsx            # Placeholder — will replace Monaco in Phase 4
      whiteboard/
        TldrawBoard.tsx                 # Placeholder — will replace custom whiteboard in Phase 4
      settings/
        WorkspaceSettings.tsx           # Extracted from WorkspaceLayout.tsx (SettingsModal component)
      participants/
        ParticipantsPanel.tsx           # Extracted from WorkspaceLayout.tsx (ParticipantsPanel)
        InviteModal.tsx                 # Extracted from WorkspaceLayout.tsx (InviteModal)
      helpers/
        tree.ts                         # Extracted from WorkspaceLayout.tsx (addNodeToTree, removeNodeFromTree, updateNodeInTree, findNode)
        colors.ts                       # Extracted from WorkspaceLayout.tsx (getUserColor)
      components/
        ToastContainer.tsx              # Extracted from WorkspaceLayout.tsx
        StatusBar.tsx                   # Extracted from WorkspaceLayout.tsx (StatusBar)
        Whiteboard.tsx                  # Extracted from WorkspaceLayout.tsx (current Whiteboard — kept until Phase 4)
    dashboard/
      Dashboard.tsx                     # Moves from pages/Dashboard.tsx
      components/
        GlassCard.tsx                   # Extracted from Dashboard.tsx
        StatBadge.tsx                   # Extracted from Dashboard.tsx
        QuickAction.tsx                 # Extracted from Dashboard.tsx
      modals/
        CollabChoiceModal.tsx           # Extracted from Dashboard.tsx
        JoinSessionModal.tsx            # Extracted from Dashboard.tsx
        SessionSetupModal.tsx           # Extracted from Dashboard.tsx
        ComingSoonModal.tsx             # Extracted from Dashboard.tsx
      constants/
        themeStyles.ts                  # Extracted from Dashboard.tsx (THEME_STYLES)
    landing/
      LandingPage.tsx                   # Moves from pages/Landing.tsx
      sections/
        AuthModal.tsx                   # Extracted from Landing.tsx (current AuthModal — kept until Phase 2)
        FeatureVisual.tsx               # Extracted from Landing.tsx
    settings/
      SettingsModal.tsx                 # Placeholder — will be built in Phase 3 (re-exports SettingsPage for now)
      tabs/
        ProfileTab.tsx                  # Extracted from pages/Settings.tsx (ProfileSection)
        AnalyticsTab.tsx                # Extracted from pages/Settings.tsx (AnalyticsSection + chart components)
        AppearanceTab.tsx               # Extracted from pages/Settings.tsx (AppearanceSection + sub-components)
        SecurityTab.tsx                 # Extracted from pages/Settings.tsx (SecuritySection)
        BillingTab.tsx                  # Extracted from pages/Settings.tsx (BillingSection)
        SupportTab.tsx                  # Extracted from pages/Settings.tsx (SupportSection)
      constants/
        themeStyles.ts                  # Extracted from pages/Settings.tsx (THEME_STYLES)
      components/
        AvatarCustomizer.tsx            # Extracted from pages/Settings.tsx
        RoleCursorPicker.tsx            # Extracted from pages/Settings.tsx
        EditorThemePreview.tsx          # Extracted from pages/Settings.tsx
        SmoothAreaChart.tsx             # Extracted from pages/Settings.tsx
        DoubleBarChart.tsx              # Extracted from pages/Settings.tsx
        HeatmapGrid.tsx                 # Extracted from pages/Settings.tsx
  hooks/
    useKeyboardShortcut.ts              # New — keyboard shortcut hook (placeholder)
    useLocalStorage.ts                  # New — localStorage hook (placeholder)
  lib/
    supabase.ts                         # New — Supabase client with fallback
    upstash.ts                          # New — Upstash Redis client with fallback
    clerk.ts                            # New — Clerk config with fallback
    hocuspocus.ts                       # New — Hocuspocus provider with fallback
    piston.ts                           # New — Piston API client with fallback
  types/
    index.ts                            # Moves from ./types.ts
  constants/
    themes.ts                           # Moves workspace themes from ./constants.ts
    languages.ts                        # New — extracted LANGUAGE_MAP from WorkspaceLayout
    index.ts                            # Re-exports + MOCK_USER, RECENT_ROOMS, etc. from ./constants.ts
  stores/
    EventSocketContext.tsx              # Moves from contexts/SocketContext.tsx (renamed)
  pages/
    Room.tsx                            # Moves from pages/Room.tsx (thin wrapper, stays as page)

server/
  index.ts                              # Moves from ./server.js (converted to TS)
  services/
    redis.ts                            # Upstash Redis connection (extracted from server.js)
    piston.ts                           # Code execution handler (placeholder)
  helpers/
    tree.ts                             # Extracted from server.js (addNodeToTree, deleteNodeFromTree, updateNodeInTree, findNode)
```

### Files to DELETE (after migration)
```
./App.tsx
./index.tsx
./types.ts
./constants.ts
./contexts/AuthContext.tsx
./contexts/SocketContext.tsx
./contexts/                             # Empty dir
./components/ui/Layout.tsx
./components/workspace/WorkspaceLayout.tsx
./components/                           # Empty dir
./pages/Landing.tsx
./pages/Dashboard.tsx
./pages/Settings.tsx
./pages/Room.tsx
./pages/                                # Empty dir
./server.js
```

### Files to MODIFY
```
./index.html                            # Update script src from /index.tsx to /src/main.tsx
./vite.config.ts                        # Update @ alias to point to src/
./.env.local                            # Add all API key placeholders
./.gitignore                            # Add .superpowers/
./package.json                          # Add new dependencies
./tsconfig.json                         # Update include paths
```

---

## Task 1: Create directory structure

**Files:**
- Create: All directories listed above

- [ ] **Step 1: Create all directories**

```bash
mkdir -p src/components/ui
mkdir -p src/features/auth/hooks
mkdir -p src/features/workspace/panels
mkdir -p src/features/workspace/editor
mkdir -p src/features/workspace/whiteboard
mkdir -p src/features/workspace/settings
mkdir -p src/features/workspace/participants
mkdir -p src/features/workspace/helpers
mkdir -p src/features/workspace/components
mkdir -p src/features/dashboard/components
mkdir -p src/features/dashboard/modals
mkdir -p src/features/dashboard/constants
mkdir -p src/features/landing/sections
mkdir -p src/features/settings/tabs
mkdir -p src/features/settings/constants
mkdir -p src/features/settings/components
mkdir -p src/hooks
mkdir -p src/lib
mkdir -p src/types
mkdir -p src/constants
mkdir -p src/stores
mkdir -p src/pages
mkdir -p server/services
mkdir -p server/helpers
```

- [ ] **Step 2: Verify directories created**

Run: `find src server -type d | sort`
Expected: All directories from the file map listed above

- [ ] **Step 3: Commit**

```bash
git add src/ server/
git commit -m "chore: create directory structure for hybrid monorepo"
```

---

## Task 2: Move and split types, constants, and shared utilities

**Files:**
- Create: `src/types/index.ts`, `src/constants/themes.ts`, `src/constants/languages.ts`, `src/constants/index.ts`
- Delete: `./types.ts`, `./constants.ts`

- [ ] **Step 1: Move types**

Copy `./types.ts` to `src/types/index.ts` — content is identical, no changes needed.

- [ ] **Step 2: Split constants — themes**

Create `src/constants/themes.ts` containing only `WORKSPACE_THEME_CONFIG` and its imports from `src/types/index.ts`:

```typescript
import { WorkspaceTheme } from '../types';

export const WORKSPACE_THEME_CONFIG: Record<WorkspaceTheme, { /* ... same type ... */ }> = {
    // ... exact content of WORKSPACE_THEME_CONFIG from constants.ts lines 98-233
};
```

- [ ] **Step 3: Split constants — languages**

Create `src/constants/languages.ts`:

```typescript
export const LANGUAGE_MAP: Record<string, { ext: string; piston: string; monaco: string; defaultContent: string }> = {
    // ... exact content of LANGUAGE_MAP from WorkspaceLayout.tsx lines 30-37
};
```

- [ ] **Step 4: Create constants barrel**

Create `src/constants/index.ts` re-exporting everything plus the remaining mock data:

```typescript
export { WORKSPACE_THEME_CONFIG } from './themes';
export { LANGUAGE_MAP } from './languages';

// Mock data (retained from original constants.ts)
import { FileNode, Room, User } from '../types';

export const MOCK_USER: User = { /* ... exact content from constants.ts lines 4-61 ... */ };
export const RECENT_ROOMS: Room[] = [ /* ... lines 63-67 ... */ ];
export const INITIAL_FILES: FileNode[] = [ /* ... lines 69-89 ... */ ];
export const MOCK_NEWS = [ /* ... lines 91-94 ... */ ];
export const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b'];
```

- [ ] **Step 5: Delete old files**

```bash
rm ./types.ts ./constants.ts
```

- [ ] **Step 6: Verify no broken imports yet (we'll fix imports in a later task)**

```bash
ls src/types/index.ts src/constants/themes.ts src/constants/languages.ts src/constants/index.ts
```
Expected: All four files exist

- [ ] **Step 7: Commit**

```bash
git add src/types/ src/constants/ && git rm types.ts constants.ts
git commit -m "refactor: move types and constants into src/ with feature splits"
```

---

## Task 3: Move auth context and socket context

**Files:**
- Create: `src/features/auth/AuthContext.tsx`, `src/features/auth/hooks/useAuth.ts`, `src/stores/EventSocketContext.tsx`
- Delete: `./contexts/AuthContext.tsx`, `./contexts/SocketContext.tsx`

- [ ] **Step 1: Move AuthContext**

Copy `./contexts/AuthContext.tsx` to `src/features/auth/AuthContext.tsx`. Update its imports:

```typescript
import { User, UserTier } from '../../types';
```

- [ ] **Step 2: Create useAuth barrel**

Create `src/features/auth/hooks/useAuth.ts`:

```typescript
export { useAuth } from '../AuthContext';
```

- [ ] **Step 3: Move SocketContext with rename**

Copy `./contexts/SocketContext.tsx` to `src/stores/EventSocketContext.tsx`. Update its imports:

```typescript
import { useAuth } from '../features/auth/hooks/useAuth';
```

Also rename the export:

```typescript
// Keep useSocket name for backward compat during migration
export const useSocket = () => { /* ... same ... */ };
```

- [ ] **Step 4: Delete old files**

```bash
git rm -r contexts/
```

- [ ] **Step 5: Commit**

```bash
git add src/features/auth/ src/stores/
git commit -m "refactor: move auth and socket contexts into src/"
```

---

## Task 4: Move and split Layout components

**Files:**
- Create: `src/components/ui/Layout.tsx`, `src/components/ui/Modal.tsx`
- Delete: `./components/ui/Layout.tsx`

- [ ] **Step 1: Move Layout**

Copy `./components/ui/Layout.tsx` to `src/components/ui/Layout.tsx`. Update imports:

```typescript
import { useAuth } from '../../features/auth/hooks/useAuth';
import { DashboardTheme } from '../../types';
```

- [ ] **Step 2: Create Modal component**

Create `src/components/ui/Modal.tsx`:

```typescript
import React, { useEffect } from 'react';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    children: React.ReactNode;
    className?: string;
    maxWidth?: string;
}

export const Modal: React.FC<ModalProps> = ({ isOpen, onClose, children, className = '', maxWidth = 'max-w-lg' }) => {
    useEffect(() => {
        if (isOpen) {
            document.body.style.overflow = 'hidden';
            return () => { document.body.style.overflow = ''; };
        }
    }, [isOpen]);

    useEffect(() => {
        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onClose();
        };
        if (isOpen) {
            window.addEventListener('keydown', handleEsc);
            return () => window.removeEventListener('keydown', handleEsc);
        }
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center px-4">
            <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={onClose} />
            <div className={`relative ${maxWidth} w-full animate-fade-in ${className}`}>
                {children}
            </div>
        </div>
    );
};
```

- [ ] **Step 3: Delete old file**

```bash
git rm -r components/
```

- [ ] **Step 4: Commit**

```bash
git add src/components/
git commit -m "refactor: move Layout and create Modal component in src/"
```

---

## Task 5: Move and split Landing page

**Files:**
- Create: `src/features/landing/LandingPage.tsx`, `src/features/landing/sections/AuthModal.tsx`, `src/features/landing/sections/FeatureVisual.tsx`
- Delete: `./pages/Landing.tsx`

- [ ] **Step 1: Extract AuthModal**

Create `src/features/landing/sections/AuthModal.tsx` with the `AuthModal` component from `pages/Landing.tsx` (lines 8-101). Update imports:

```typescript
import React, { useState } from 'react';
import { Loader2, Github, User } from 'lucide-react';
```

Export: `export const AuthModal = ({ onClose, onLogin }: { onClose: () => void, onLogin: (u: string, p: string) => Promise<void> }) => { ... };`

- [ ] **Step 2: Extract FeatureVisual**

Create `src/features/landing/sections/FeatureVisual.tsx` with the `FEATURES` array and `FeatureVisual` component from `pages/Landing.tsx` (lines 104-319). Update imports:

```typescript
import React from 'react';
import { Users, PenTool, Cpu, Video } from 'lucide-react';

export const FEATURES = [ /* ... lines 104-137 ... */ ];
export const FeatureVisual = ({ activeFeature }: { activeFeature: number }) => { /* ... lines 139-319 ... */ };
```

- [ ] **Step 3: Create LandingPage**

Create `src/features/landing/LandingPage.tsx` importing from the extracted modules:

```typescript
import React, { useState, useEffect } from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { MarketingLayout } from '../../components/ui/Layout';
import { useAuth } from '../auth/hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { AuthModal } from './sections/AuthModal';
import { FEATURES, FeatureVisual } from './sections/FeatureVisual';

export const LandingPage = () => { /* ... lines 321-429 from Landing.tsx ... */ };
```

- [ ] **Step 4: Delete old file**

```bash
git rm pages/Landing.tsx
```

- [ ] **Step 5: Commit**

```bash
git add src/features/landing/
git commit -m "refactor: move and split Landing page into feature module"
```

---

## Task 6: Move and split Dashboard

**Files:**
- Create: `src/features/dashboard/Dashboard.tsx`, `src/features/dashboard/components/GlassCard.tsx`, `src/features/dashboard/components/StatBadge.tsx`, `src/features/dashboard/components/QuickAction.tsx`, `src/features/dashboard/modals/CollabChoiceModal.tsx`, `src/features/dashboard/modals/JoinSessionModal.tsx`, `src/features/dashboard/modals/SessionSetupModal.tsx`, `src/features/dashboard/modals/ComingSoonModal.tsx`, `src/features/dashboard/constants/themeStyles.ts`
- Delete: `./pages/Dashboard.tsx`

- [ ] **Step 1: Extract dashboard theme styles**

Create `src/features/dashboard/constants/themeStyles.ts` with `THEME_STYLES` from `Dashboard.tsx` (lines 15-118).

- [ ] **Step 2: Extract GlassCard, StatBadge, QuickAction**

Create each as a separate file in `src/features/dashboard/components/`:

- `GlassCard.tsx` — lines 120-134
- `StatBadge.tsx` — lines 136-146
- `QuickAction.tsx` — lines 148-169

Each imports React and exports its component.

- [ ] **Step 3: Extract modals**

Create each modal in `src/features/dashboard/modals/`:

- `CollabChoiceModal.tsx` — lines 173-205
- `JoinSessionModal.tsx` — lines 207-276
- `SessionSetupModal.tsx` — lines 278-365
- `ComingSoonModal.tsx` — lines 368-385

Each imports from `lucide-react` as needed.

- [ ] **Step 4: Create Dashboard main file**

Create `src/features/dashboard/Dashboard.tsx` importing from all extracted modules:

```typescript
import React, { useState, useEffect, useRef } from 'react';
import { AppLayout } from '../../components/ui/Layout';
import { useAuth } from '../auth/hooks/useAuth';
import { useSocket } from '../../stores/EventSocketContext';
import { useNavigate } from 'react-router-dom';
import { Clock, Zap, ArrowRight, Terminal, Users, Play, Code, MessageSquare, X, LogIn, Plus, ArrowLeft, Rocket, ChevronDown, Check, Loader2, AlertCircle } from 'lucide-react';
import { MOCK_NEWS } from '../../constants';
import { Room } from '../../types';
import { THEME_STYLES } from './constants/themeStyles';
import { GlassCard } from './components/GlassCard';
import { StatBadge } from './components/StatBadge';
import { QuickAction } from './components/QuickAction';
import { CollabChoiceModal } from './modals/CollabChoiceModal';
import { JoinSessionModal } from './modals/JoinSessionModal';
import { SessionSetupModal } from './modals/SessionSetupModal';
import { ComingSoonModal } from './modals/ComingSoonModal';

export const Dashboard = () => { /* ... lines 387-686 ... */ };
```

- [ ] **Step 5: Delete old file**

```bash
git rm pages/Dashboard.tsx
```

- [ ] **Step 6: Commit**

```bash
git add src/features/dashboard/
git commit -m "refactor: move and split Dashboard into feature module"
```

---

## Task 7: Move and split Settings page

**Files:**
- Create: `src/features/settings/SettingsModal.tsx`, all tab files, all component files, `src/features/settings/constants/themeStyles.ts`
- Delete: `./pages/Settings.tsx`

- [ ] **Step 1: Extract settings theme styles**

Create `src/features/settings/constants/themeStyles.ts` with `THEME_STYLES` from `Settings.tsx` (lines 17-138).

- [ ] **Step 2: Extract chart components**

Create in `src/features/settings/components/`:

- `SmoothAreaChart.tsx` — lines 268-483
- `DoubleBarChart.tsx` — lines 484-518
- `HeatmapGrid.tsx` — lines 519-551

- [ ] **Step 3: Extract settings sub-components**

Create in `src/features/settings/components/`:

- `AvatarCustomizer.tsx` — lines 1074-1093
- `RoleCursorPicker.tsx` — lines 1094-1167
- `EditorThemePreview.tsx` — lines 1168-1206

- [ ] **Step 4: Extract tab sections**

Create each tab in `src/features/settings/tabs/`:

- `ProfileTab.tsx` — `ProfileSection` (lines 1358-1413) — imports AvatarCustomizer
- `AnalyticsTab.tsx` — `AnalyticsSection` (lines 552-903) — imports chart components
- `AppearanceTab.tsx` — `AppearanceSection` (lines 1207-1357) — imports RoleCursorPicker, EditorThemePreview
- `SecurityTab.tsx` — `SecuritySection` (lines 1414-1415 + the full component)
- `BillingTab.tsx` — `BillingSection` (lines 904-1066)
- `SupportTab.tsx` — `SupportSection` (lines 1416-end)

Each tab receives `user`, `theme`, and relevant callbacks as props.

- [ ] **Step 5: Create SettingsModal (temporary page wrapper)**

Create `src/features/settings/SettingsModal.tsx` — for now this re-creates the SettingsPage with the same sidebar layout, importing from all tabs. It will be converted to a modal in Phase 3.

```typescript
import React, { useState } from 'react';
import { AppLayout } from '../../components/ui/Layout';
import { useAuth } from '../auth/hooks/useAuth';
import { User, BarChart2, Palette, Shield, CreditCard, HelpCircle, LogOut } from 'lucide-react';
import { THEME_STYLES } from './constants/themeStyles';
import { ProfileTab } from './tabs/ProfileTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { AppearanceTab } from './tabs/AppearanceTab';
import { SecurityTab } from './tabs/SecurityTab';
import { BillingTab } from './tabs/BillingTab';
import { SupportTab } from './tabs/SupportTab';

export const SettingsPage = () => { /* ... lines 140-264 ... */ };
```

- [ ] **Step 6: Delete old file**

```bash
git rm pages/Settings.tsx
```

- [ ] **Step 7: Commit**

```bash
git add src/features/settings/
git commit -m "refactor: move and split Settings into feature module with tabs"
```

---

## Task 8: Move and split WorkspaceLayout

**Files:**
- Create: All workspace feature files listed in the file map
- Delete: `./components/workspace/WorkspaceLayout.tsx`

- [ ] **Step 1: Extract tree helpers**

Create `src/features/workspace/helpers/tree.ts`:

```typescript
import { FileNode } from '../../../types';

export const addNodeToTree = (nodes: FileNode[], parentId: string | null, newNode: FileNode): FileNode[] => { /* lines 40-51 */ };
export const removeNodeFromTree = (nodes: FileNode[], nodeId: string): FileNode[] => { /* lines 53-60 */ };
export const updateNodeInTree = (nodes: FileNode[], nodeId: string, updates: Partial<FileNode>): FileNode[] => { /* lines 62-67 */ };
export const findNode = (nodes: FileNode[], id: string): FileNode | null => { /* lines 70-78 */ };
```

- [ ] **Step 2: Extract color helper**

Create `src/features/workspace/helpers/colors.ts`:

```typescript
export const getUserColor = (userId: string) => { /* lines 97-104 */ };
```

- [ ] **Step 3: Extract FileExplorer components**

Create `src/features/workspace/panels/FileExplorer.tsx` containing `FileTreeItem`, `FileContextMenu`, and `FilePlusIcon` (lines 121-345). Import tree helpers and types.

- [ ] **Step 4: Extract AIChatPanel**

Create `src/features/workspace/panels/AIChatPanel.tsx` — lines 485-607. Import types and icons.

- [ ] **Step 5: Extract participants and invite**

Create `src/features/workspace/participants/ParticipantsPanel.tsx` — lines 379-483.
Create `src/features/workspace/participants/InviteModal.tsx` — lines 347-376.

- [ ] **Step 6: Extract TerminalPanel**

Create `src/features/workspace/panels/TerminalPanel.tsx` — extract the terminal rendering section from the main Workspace component (terminal output display, input handling, and scroll-to-bottom logic).

- [ ] **Step 7: Extract StatusBar and ToastContainer**

Create `src/features/workspace/components/StatusBar.tsx` — lines 608-641.
Create `src/features/workspace/components/ToastContainer.tsx` — lines 108-119.

- [ ] **Step 8: Extract Whiteboard (temporary — replaced in Phase 4)**

Create `src/features/workspace/components/Whiteboard.tsx` — lines 700-820. Keep the full canvas whiteboard for now.

- [ ] **Step 9: Extract WorkspaceSettings (current SettingsModal)**

Create `src/features/workspace/settings/WorkspaceSettings.tsx` — lines 642-698 (the current workspace `SettingsModal`).

- [ ] **Step 10: Create placeholder files**

Create `src/features/workspace/editor/CodeMirrorEditor.tsx`:

```typescript
import React from 'react';

// Placeholder — Monaco is still used. CodeMirror 6 replaces this in Phase 4.
export const CodeMirrorEditor = () => {
    return <div>CodeMirror placeholder — Monaco still active</div>;
};
```

Create `src/features/workspace/whiteboard/TldrawBoard.tsx`:

```typescript
import React from 'react';

// Placeholder — tldraw replaces custom whiteboard in Phase 4.
export const TldrawBoard = () => {
    return <div>tldraw placeholder — custom whiteboard still active</div>;
};
```

- [ ] **Step 11: Create main WorkspaceLayout**

Create `src/features/workspace/WorkspaceLayout.tsx` — the main `Workspace` export (lines 821-end), importing from all extracted modules. This is the largest file and keeps the orchestration logic (state management, socket event handlers, editor rendering) while delegating UI to extracted components.

Update all imports to point to the new locations.

- [ ] **Step 12: Delete old file**

```bash
git rm -r components/
```

- [ ] **Step 13: Commit**

```bash
git add src/features/workspace/
git commit -m "refactor: move and split WorkspaceLayout into feature module"
```

---

## Task 9: Move Room page and App entry point

**Files:**
- Create: `src/pages/Room.tsx`, `src/App.tsx`, `src/main.tsx`
- Delete: `./pages/Room.tsx`, `./App.tsx`, `./index.tsx`, `./pages/`

- [ ] **Step 1: Move Room page**

Copy `./pages/Room.tsx` to `src/pages/Room.tsx`. Update imports:

```typescript
import { Workspace } from '../features/workspace/WorkspaceLayout';
import { RoomType } from '../types';
```

- [ ] **Step 2: Move App.tsx**

Copy `./App.tsx` to `src/App.tsx`. Update all imports:

```typescript
import React from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { SocketProvider } from './stores/EventSocketContext';
import { LandingPage } from './features/landing/LandingPage';
import { Dashboard } from './features/dashboard/Dashboard';
import { RoomPage } from './pages/Room';
import { SettingsPage } from './features/settings/SettingsModal';
```

- [ ] **Step 3: Create main.tsx**

Create `src/main.tsx`:

```typescript
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
```

- [ ] **Step 4: Delete old files**

```bash
git rm App.tsx index.tsx
git rm -r pages/
```

- [ ] **Step 5: Commit**

```bash
git add src/pages/ src/App.tsx src/main.tsx
git commit -m "refactor: move App, main entry point, and Room page into src/"
```

---

## Task 10: Update build configuration

**Files:**
- Modify: `./index.html`, `./vite.config.ts`, `./tsconfig.json`, `./.gitignore`

- [ ] **Step 1: Update index.html**

Change the script src:

```html
<!-- Before -->
<script type="module" src="/index.tsx"></script>
<!-- After -->
<script type="module" src="/src/main.tsx"></script>
```

- [ ] **Step 2: Update vite.config.ts**

Update the `@` alias to point to `src/`:

```typescript
resolve: {
  alias: {
    '@': path.resolve(__dirname, 'src'),
  }
}
```

- [ ] **Step 3: Update tsconfig.json**

Ensure `include` covers the new structure:

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "useDefineForClassFields": true,
    "lib": ["ES2020", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "skipLibCheck": true,
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": false,
    "noUnusedParameters": false,
    "noFallthroughCasesInSwitch": true,
    "baseUrl": ".",
    "paths": {
      "@/*": ["src/*"]
    }
  },
  "include": ["src", "server"]
}
```

- [ ] **Step 4: Update .gitignore**

Add `.superpowers/` line:

```
.superpowers/
```

- [ ] **Step 5: Commit**

```bash
git add index.html vite.config.ts tsconfig.json .gitignore
git commit -m "chore: update build config for src/ structure"
```

---

## Task 11: Set up environment variables

**Files:**
- Modify: `./.env.local`
- Create: `./.env.example`

- [ ] **Step 1: Create .env.example**

Create `.env.example` with all placeholders (this file IS committed — no real keys):

```env
# Dev Mode — set to true to enable dev access bypass (no Clerk needed)
VITE_DEV_MODE=true

# Clerk Authentication
VITE_CLERK_PUBLISHABLE_KEY=pk_test_your-key-here
CLERK_SECRET_KEY=sk_test_your-key-here

# Supabase Database
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key-here

# Upstash Redis
UPSTASH_REDIS_REST_URL=https://your-instance.upstash.io
UPSTASH_REDIS_REST_TOKEN=your-token-here

# Hocuspocus Collaboration
HOCUSPOCUS_SECRET=your-secret-here

# Piston Code Execution
VITE_PISTON_API_URL=https://emkc.org/api/v2/piston

# Gemini AI
GEMINI_API_KEY=your-gemini-key-here
```

- [ ] **Step 2: Update .env.local**

Update `.env.local` to include all variables with dev mode enabled:

```env
VITE_DEV_MODE=true
GEMINI_API_KEY=PLACEHOLDER_API_KEY
```

- [ ] **Step 3: Commit**

```bash
git add .env.example
git commit -m "chore: add .env.example with all service API key placeholders"
```

---

## Task 12: Create service client scaffolding with mock fallbacks

**Files:**
- Create: `src/lib/supabase.ts`, `src/lib/upstash.ts`, `src/lib/clerk.ts`, `src/lib/hocuspocus.ts`, `src/lib/piston.ts`

- [ ] **Step 1: Create Supabase client**

Create `src/lib/supabase.ts`:

```typescript
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = !!(SUPABASE_URL && SUPABASE_ANON_KEY);

if (!isSupabaseConfigured) {
    console.warn('[Supabase] No VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — using localStorage fallback.');
}

// Client will be initialized in Phase 4 when @supabase/supabase-js is installed.
// For now, export a placeholder that consumers can check with isSupabaseConfigured.
export const supabase = null;
```

- [ ] **Step 2: Create Upstash client**

Create `src/lib/upstash.ts`:

```typescript
const UPSTASH_URL = import.meta.env.VITE_UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = import.meta.env.VITE_UPSTASH_REDIS_REST_TOKEN;

export const isUpstashConfigured = !!(UPSTASH_URL && UPSTASH_TOKEN);

if (!isUpstashConfigured) {
    console.warn('[Upstash] No Redis credentials — using in-memory fallback on server.');
}

export const upstash = null;
```

- [ ] **Step 3: Create Clerk config**

Create `src/lib/clerk.ts`:

```typescript
export const CLERK_PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

export const isClerkConfigured = !!CLERK_PUBLISHABLE_KEY;
export const isDevMode = import.meta.env.VITE_DEV_MODE === 'true';

if (!isClerkConfigured && !isDevMode) {
    console.warn('[Clerk] No VITE_CLERK_PUBLISHABLE_KEY and dev mode is off — auth will be blocked.');
}

if (!isClerkConfigured && isDevMode) {
    console.info('[Clerk] Dev mode active — using local auth bypass.');
}
```

- [ ] **Step 4: Create Hocuspocus config**

Create `src/lib/hocuspocus.ts`:

```typescript
export const isHocuspocusConfigured = !!import.meta.env.VITE_HOCUSPOCUS_URL;

if (!isHocuspocusConfigured) {
    console.warn('[Hocuspocus] No server URL — collaboration will use local Yjs only.');
}

// HocuspocusProvider will be set up in Phase 4 when the package is installed.
export const hocuspocus = null;
```

- [ ] **Step 5: Create Piston client**

Create `src/lib/piston.ts`:

```typescript
const PISTON_API_URL = import.meta.env.VITE_PISTON_API_URL || 'https://emkc.org/api/v2/piston';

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
    return {
        output: data.run?.output || '',
        error: data.run?.stderr || '',
        exitCode: data.run?.code || 0,
    };
};
```

- [ ] **Step 6: Commit**

```bash
git add src/lib/
git commit -m "feat: add service client scaffolding with mock fallbacks"
```

---

## Task 13: Create placeholder hooks

**Files:**
- Create: `src/hooks/useKeyboardShortcut.ts`, `src/hooks/useLocalStorage.ts`

- [ ] **Step 1: Create useKeyboardShortcut**

Create `src/hooks/useKeyboardShortcut.ts`:

```typescript
import { useEffect } from 'react';

interface ShortcutConfig {
    key: string;
    ctrlKey?: boolean;
    shiftKey?: boolean;
    altKey?: boolean;
    action: () => void;
}

export const useKeyboardShortcut = (shortcuts: ShortcutConfig[]) => {
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            for (const shortcut of shortcuts) {
                if (
                    e.key === shortcut.key &&
                    !!e.ctrlKey === !!shortcut.ctrlKey &&
                    !!e.shiftKey === !!shortcut.shiftKey &&
                    !!e.altKey === !!shortcut.altKey
                ) {
                    e.preventDefault();
                    shortcut.action();
                    return;
                }
            }
        };

        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [shortcuts]);
};
```

- [ ] **Step 2: Create useLocalStorage**

Create `src/hooks/useLocalStorage.ts`:

```typescript
import { useState, useEffect } from 'react';

export function useLocalStorage<T>(key: string, initialValue: T): [T, (value: T | ((prev: T) => T)) => void] {
    const [storedValue, setStoredValue] = useState<T>(() => {
        try {
            const item = window.localStorage.getItem(key);
            return item ? JSON.parse(item) : initialValue;
        } catch {
            return initialValue;
        }
    });

    useEffect(() => {
        try {
            window.localStorage.setItem(key, JSON.stringify(storedValue));
        } catch {
            // Storage full or unavailable
        }
    }, [key, storedValue]);

    return [storedValue, setStoredValue];
}
```

- [ ] **Step 3: Commit**

```bash
git add src/hooks/
git commit -m "feat: add useKeyboardShortcut and useLocalStorage hooks"
```

---

## Task 14: Create server scaffolding

**Files:**
- Create: `server/index.ts`, `server/services/redis.ts`, `server/services/piston.ts`, `server/helpers/tree.ts`
- Delete: `./server.js`

- [ ] **Step 1: Extract server tree helpers**

Create `server/helpers/tree.ts` with the server-side tree functions from `server.js` (lines 51-107). These are the mutable versions (different from client-side immutable ones):

```typescript
export const addNodeToTree = (nodes: any[], parentId: string | null, newNode: any): boolean => { /* lines 51-68 */ };
export const deleteNodeFromTree = (nodes: any[], nodeId: string): any => { /* lines 70-83 */ };
export const updateNodeInTree = (nodes: any[], nodeId: string, updates: any): boolean => { /* lines 85-96 */ };
export const findNode = (nodes: any[], id: string): any => { /* lines 98-107 */ };
```

- [ ] **Step 2: Create Redis service**

Create `server/services/redis.ts`:

```typescript
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

export const isRedisConfigured = !!(UPSTASH_URL && UPSTASH_TOKEN);

// For Phase 1, keep using the existing redis client pattern from server.js.
// In Phase 4, this will be replaced with @upstash/redis.
// The current server.js redis connection is preserved in server/index.ts.

if (!isRedisConfigured) {
    console.warn('[Redis] No Upstash credentials — using in-memory Map fallback.');
}

// In-memory fallback for development without Redis
export class InMemoryStore {
    private store = new Map<string, any>();
    private sets = new Map<string, Set<string>>();
    private hashes = new Map<string, Map<string, string>>();

    async exists(key: string) { return this.store.has(key) || this.hashes.has(key) ? 1 : 0; }
    async hSet(key: string, ...args: any[]) {
        if (!this.hashes.has(key)) this.hashes.set(key, new Map());
        const map = this.hashes.get(key)!;
        if (typeof args[0] === 'object') {
            for (const [k, v] of Object.entries(args[0])) map.set(k, String(v));
        } else {
            map.set(args[0], args[1]);
        }
    }
    async hGet(key: string, field: string) { return this.hashes.get(key)?.get(field) ?? null; }
    async hGetAll(key: string) {
        const map = this.hashes.get(key);
        if (!map) return {};
        return Object.fromEntries(map);
    }
    async hDel(key: string, field: string) { this.hashes.get(key)?.delete(field); }
    async hLen(key: string) { return this.hashes.get(key)?.size ?? 0; }
    async del(key: string) { this.store.delete(key); this.hashes.delete(key); this.sets.delete(key); }
    async sAdd(key: string, member: string) {
        if (!this.sets.has(key)) this.sets.set(key, new Set());
        this.sets.get(key)!.add(member);
    }
    async sMembers(key: string) { return Array.from(this.sets.get(key) ?? []); }
    async sRem(key: string, member: string) { this.sets.get(key)?.delete(member); }
    async connect() { console.log('[InMemoryStore] Using in-memory storage (no Redis)'); }
    on(_event: string, _handler: any) {}
}
```

- [ ] **Step 3: Create Piston service placeholder**

Create `server/services/piston.ts`:

```typescript
// Placeholder — code execution will be handled via Piston API in Phase 4.
// For now, the terminal in the workspace uses client-side mock output.
export const PISTON_API_URL = process.env.VITE_PISTON_API_URL || 'https://emkc.org/api/v2/piston';
```

- [ ] **Step 4: Move server.js to server/index.ts**

Copy `./server.js` to `server/index.ts`. Update:
- Change `require` to `import` syntax
- Import tree helpers from `./helpers/tree`
- Import `InMemoryStore` from `./services/redis`
- Replace hardcoded Redis credentials with env vars
- Use `InMemoryStore` fallback when Redis is not configured

Key changes in the Redis section:

```typescript
import { InMemoryStore, isRedisConfigured } from './services/redis';
import { addNodeToTree, deleteNodeFromTree, updateNodeInTree, findNode } from './helpers/tree';

let redisClient: any;

if (isRedisConfigured) {
    const { createClient } = await import('redis');
    redisClient = createClient({
        url: process.env.UPSTASH_REDIS_REST_URL,
        password: process.env.UPSTASH_REDIS_REST_TOKEN,
    });
    redisClient.on('error', (err: any) => console.log('Redis Client Error', err));
    await redisClient.connect();
    console.log('Connected to Upstash Redis');
} else {
    redisClient = new InMemoryStore();
    await redisClient.connect();
}
```

- [ ] **Step 5: Delete old server.js**

```bash
git rm server.js
```

- [ ] **Step 6: Commit**

```bash
git add server/
git commit -m "refactor: move server to server/ with Redis fallback and env-based config"
```

---

## Task 15: Install new dependencies

**Files:**
- Modify: `./package.json`

- [ ] **Step 1: Install production dependencies**

```bash
npm install @clerk/clerk-react @supabase/supabase-js @upstash/redis @hocuspocus/provider @hocuspocus/server @tldraw/tldraw codemirror @codemirror/lang-javascript @codemirror/lang-python @codemirror/lang-java @codemirror/lang-cpp @codemirror/theme-one-dark y-codemirror.next yjs y-protocols
```

Note: These are installed now but not actively used until their respective phases. This ensures the dependency tree is resolved early and any version conflicts surface immediately.

- [ ] **Step 2: Verify package.json updated**

Run: `cat package.json | head -30`
Expected: New dependencies listed

- [ ] **Step 3: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: install dependencies for Clerk, Supabase, Upstash, Hocuspocus, tldraw, CodeMirror"
```

---

## Task 16: Verify the app builds and runs

**Files:** None (verification only)

- [ ] **Step 1: Run the dev server**

```bash
npm run dev
```

Expected: Vite starts on port 3000 without build errors.

- [ ] **Step 2: Verify in browser**

Open `http://localhost:3000` — landing page should render identically to before the restructure.

- [ ] **Step 3: Test navigation**

- Landing page loads ✓
- Auth modal opens ✓
- Login works (dev mode) ✓
- Dashboard loads ✓
- Settings page loads ✓
- Create a room → workspace loads ✓

- [ ] **Step 4: Fix any import errors**

If there are broken imports, trace each error to the file that needs updating and fix the import path. Common issues:
- Relative path depth changed (e.g., `../../types` vs `../../../types`)
- Named exports vs default exports
- Missing re-exports from barrel files

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "fix: resolve import paths after folder restructure"
```

---

## Task 17: Clean up empty directories and verify final state

- [ ] **Step 1: Remove empty old directories**

```bash
rm -rf contexts/ components/ pages/
```

(These should already be empty after git rm, but verify.)

- [ ] **Step 2: Verify final file tree**

```bash
find src server -type f | sort
```

Expected: All files from the file map above, no files in the old locations.

- [ ] **Step 3: Run build**

```bash
npm run build
```

Expected: Build succeeds with no errors.

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "chore: Phase 1 complete — folder restructure and env setup"
```
