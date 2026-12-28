# Phase 3: Settings Modal + FAB + Workspace UI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convert the dashboard settings page to a modal triggered by user avatar click, build a FAB panel controller with two modes (FAB + Classic) for workspace panels, add keyboard shortcuts, update workspace header to use user dropdown instead of gear icon, and add an Accessories tab to workspace settings.

**Architecture:** The settings page (`/settings` route) is replaced by a modal opened from the dashboard navbar avatar click. The modal reuses all existing tab components unchanged — only the shell changes from full page to modal overlay. The workspace gains a `FABController` component that manages panel visibility in two modes: FAB mode (floating action button with stacked buttons) and Classic mode (inline panel toggles). The `useKeyboardShortcut` hook (already built in Phase 1) wires up `Ctrl+B`, `Ctrl+\``, `Ctrl+L`, and `Ctrl+Shift+F`. The workspace header user dropdown already exists with Settings/Leave — it just needs the AI Bot icon removed from the header bar.

**Tech Stack:** React 19, Tailwind CSS (CDN), lucide-react, existing `useKeyboardShortcut` hook

**Spec:** `docs/superpowers/specs/2026-03-25-codecollab-restructure-design.md` (Sections 7, 8, 9)

---

## File Map

### Files to CREATE
```
src/components/ui/FAB.tsx                    # FAB component: floating button + stacked panel buttons
src/features/workspace/FABController.tsx     # FAB logic: manages FAB vs Classic mode, panel states
```

### Files to MODIFY
```
src/features/settings/SettingsModal.tsx       # Convert from full page to modal overlay with left sidebar nav
src/components/ui/Layout.tsx                  # AppLayout: avatar click opens settings modal instead of navigating
src/App.tsx                                   # Remove /settings route
src/features/workspace/WorkspaceLayout.tsx    # Remove AI Bot icon from header, add FABController, add keyboard shortcuts
src/features/workspace/settings/WorkspaceSettings.tsx  # Add Accessories tab (FAB toggle, FAB color, toast sounds)
```

### Files UNCHANGED
```
src/features/settings/tabs/*.tsx              # All 6 tab components stay exactly as-is
src/features/settings/constants/themeStyles.ts # Theme styles unchanged
src/components/ui/Modal.tsx                   # Reusable modal from Phase 1
src/hooks/useKeyboardShortcut.ts             # Already built in Phase 1
```

---

## Task 1: Convert SettingsPage to SettingsModal

**Files:**
- Modify: `src/features/settings/SettingsModal.tsx`

The current `SettingsPage` renders as a full page inside `<AppLayout>`. Convert it to a centered modal overlay using the same left-sidebar + right-content pattern but inside a fixed overlay.

- [ ] **Step 1: Replace SettingsPage with SettingsModal component**

Replace the entire file. The new component:
- Receives `isOpen` and `onClose` props
- Uses `Modal` component from `src/components/ui/Modal.tsx` for the overlay
- Left sidebar with navigation icons + Sign Out button at bottom
- Right content area renders the same tab components
- `maxWidth="max-w-5xl"` for a wide modal

```typescript
import React, { useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import { useAuth } from '../auth/hooks/useAuth';
import { User, BarChart2, Palette, Shield, CreditCard, HelpCircle, LogOut, X } from 'lucide-react';
import { THEME_STYLES } from './constants/themeStyles';
import { ProfileTab } from './tabs/ProfileTab';
import { AnalyticsTab } from './tabs/AnalyticsTab';
import { AppearanceTab } from './tabs/AppearanceTab';
import { SecurityTab } from './tabs/SecurityTab';
import { BillingTab } from './tabs/BillingTab';
import { SupportTab } from './tabs/SupportTab';

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
}

const MENU_ITEMS = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'analytics', label: 'Usage & Analytics', icon: BarChart2 },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'security', label: 'Account & Security', icon: Shield },
    { id: 'billing', label: 'Billing', icon: CreditCard },
    { id: 'support', label: 'Support Center', icon: HelpCircle },
] as const;

type TabId = typeof MENU_ITEMS[number]['id'];

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
    const { user, updateProfile, logout, updateTier } = useAuth();
    const [activeTab, setActiveTab] = useState<TabId>('profile');
    const [isSigningOut, setIsSigningOut] = useState(false);

    const handleLogout = () => {
        setIsSigningOut(true);
        setTimeout(() => {
            logout();
            onClose();
        }, 1500);
    };

    const themeName = user?.dashboardTheme || 'Default';
    const theme = THEME_STYLES[themeName] || THEME_STYLES['Default'];

    const renderContent = () => {
        switch (activeTab) {
            case 'profile': return <ProfileTab user={user} updateProfile={updateProfile} theme={theme} themeName={themeName} />;
            case 'analytics': return <AnalyticsTab user={user} theme={theme} updateTier={updateTier} />;
            case 'appearance': return <AppearanceTab user={user} updateProfile={updateProfile} theme={theme} themeName={themeName} />;
            case 'security': return <SecurityTab user={user} updateProfile={updateProfile} theme={theme} onNavigateToBilling={() => setActiveTab('billing')} />;
            case 'billing': return <BillingTab user={user} updateTier={updateTier} theme={theme} />;
            case 'support': return <SupportTab user={user} theme={theme} />;
            default: return null;
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-5xl">
            <div className={`rounded-2xl border overflow-hidden flex h-[70vh] max-h-[700px] ${theme.panelBg} ${theme.panelBorder}`}>
                {/* Left sidebar */}
                <aside className={`w-56 shrink-0 flex flex-col border-r ${theme.panelBorder}`} style={{ backgroundColor: 'rgba(0,0,0,0.15)' }}>
                    <div className="p-4 pb-2">
                        <h2 className={`text-lg font-bold ${theme.textPrimary}`}>Settings</h2>
                        <p className={`text-xs ${theme.textTertiary}`}>Manage your preferences</p>
                    </div>

                    <nav className="flex-1 p-2 space-y-1">
                        {MENU_ITEMS.map((item) => {
                            const Icon = item.icon;
                            const isActive = activeTab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => setActiveTab(item.id)}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all
                                        ${isActive ? `${theme.activeItem} shadow-md` : `${theme.inactiveItem} hover:bg-white/5`}`}
                                >
                                    <Icon className={`w-4 h-4 ${isActive ? '' : 'opacity-60'}`} />
                                    {item.label}
                                </button>
                            );
                        })}
                    </nav>

                    <div className={`p-2 border-t ${theme.panelBorder}`}>
                        <button
                            onClick={handleLogout}
                            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-red-400 hover:bg-red-500/10 transition-all group"
                        >
                            <LogOut className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
                            Sign Out
                        </button>
                    </div>
                </aside>

                {/* Right content */}
                <main className="flex-1 overflow-y-auto relative">
                    <button onClick={onClose} className="absolute top-4 right-4 z-10 p-2 hover:bg-white/10 rounded-full transition">
                        <X className="w-5 h-5 opacity-60" />
                    </button>
                    <div className="p-6 md:p-8 relative min-h-full">
                        {renderContent()}
                    </div>
                </main>
            </div>

            {/* Sign Out Overlay */}
            {isSigningOut && (
                <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center rounded-2xl">
                    <div className={`p-8 rounded-3xl flex flex-col items-center gap-4 border shadow-2xl ${theme.panelBg} ${theme.panelBorder}`}>
                        <div className="relative">
                            <div className="w-12 h-12 rounded-full border-2 border-t-transparent border-blue-500 animate-spin" />
                            <LogOut className="w-6 h-6 text-blue-500 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                        </div>
                        <div className="text-center">
                            <h3 className={`text-lg font-bold ${theme.textPrimary}`}>Signing Out...</h3>
                            <p className={`text-sm ${theme.textSecondary}`}>See you next time!</p>
                        </div>
                    </div>
                </div>
            )}
        </Modal>
    );
};
```

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build succeeds (SettingsModal is not yet imported anywhere with new interface, old callers will break — that's fine, we fix in Task 2).

- [ ] **Step 3: Commit**

```bash
git add src/features/settings/SettingsModal.tsx
git commit -m "refactor: convert SettingsPage to SettingsModal with left sidebar nav"
```

---

## Task 2: Update AppLayout to open SettingsModal from avatar click

**Files:**
- Modify: `src/components/ui/Layout.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Update AppLayout to manage SettingsModal**

In `src/components/ui/Layout.tsx`, update the `AppLayout` component:

1. Add state: `const [showSettings, setShowSettings] = useState(false);`
2. Add import: `import { SettingsModal } from '../../features/settings/SettingsModal';`
3. Change the avatar button from `onClick={() => navigate('/settings')}` to `onClick={() => setShowSettings(true)}`
4. Change `title="Go to Settings"` to `title="Settings"`
5. Add `<SettingsModal isOpen={showSettings} onClose={() => setShowSettings(false)} />` before the closing `</div>` of AppLayout

Current avatar button (lines 134-142):
```tsx
<button
    onClick={() => navigate('/settings')}
    className="w-9 h-9 rounded-full p-[2px] bg-gradient-to-tr from-blue-500 to-purple-500 overflow-hidden hover:scale-105 transition shadow-lg"
    title="Go to Settings"
>
```

Change to:
```tsx
<button
    onClick={() => setShowSettings(true)}
    className="w-9 h-9 rounded-full p-[2px] bg-gradient-to-tr from-blue-500 to-purple-500 overflow-hidden hover:scale-105 transition shadow-lg"
    title="Settings"
>
```

- [ ] **Step 2: Remove /settings route from App.tsx**

In `src/App.tsx`:

1. Remove the import of `SettingsPage` (line 10): `import { SettingsPage } from './features/settings/SettingsModal';` — this export no longer exists after Task 1 renamed it to `SettingsModal`.
2. Remove the route (line 25): `<Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />`

- [ ] **Step 3: Verify build**

Run: `npx vite build`
Expected: Build succeeds. The `/settings` route no longer exists.

- [ ] **Step 4: Commit**

```bash
git add src/components/ui/Layout.tsx src/App.tsx
git commit -m "feat: settings modal triggered by avatar click, remove /settings route"
```

---

## Task 3: Build FAB component

**Files:**
- Create: `src/components/ui/FAB.tsx`

- [ ] **Step 1: Create FAB component**

The FAB is a floating action button in the bottom-right of the workspace. When closed, it shows a Layers icon. When open, it becomes X and 3 buttons stack vertically above it (File Explorer, Terminal, AI Chat). Each button shows active/inactive state based on whether its panel is expanded.

```typescript
import React from 'react';
import { Layers, X, FolderTree, Terminal, Bot } from 'lucide-react';

interface FABProps {
    isOpen: boolean;
    onToggle: () => void;
    panels: {
        explorer: boolean;
        terminal: boolean;
        aiChat: boolean;
    };
    onTogglePanel: (panel: 'explorer' | 'terminal' | 'aiChat') => void;
    colorMode: 'colorful' | 'theme';
    accentColor: string;
}

const PANEL_BUTTONS = [
    { key: 'explorer' as const, icon: FolderTree, label: 'File Explorer', activeColor: 'bg-blue-500' },
    { key: 'terminal' as const, icon: Terminal, label: 'Terminal', activeColor: 'bg-emerald-500' },
    { key: 'aiChat' as const, icon: Bot, label: 'AI Chat', activeColor: 'bg-purple-500' },
];

export const FAB: React.FC<FABProps> = ({ isOpen, onToggle, panels, onTogglePanel, colorMode, accentColor }) => {
    const fabBg = colorMode === 'colorful'
        ? 'bg-gradient-to-tr from-blue-600 via-purple-600 to-pink-500'
        : '';

    return (
        <div className="fixed bottom-6 right-6 z-50 flex flex-col items-center gap-3">
            {/* Panel buttons — visible when FAB is open */}
            {isOpen && (
                <div className="flex flex-col gap-2 animate-fade-in">
                    {PANEL_BUTTONS.map((btn) => {
                        const Icon = btn.icon;
                        const isActive = panels[btn.key];
                        return (
                            <button
                                key={btn.key}
                                onClick={() => onTogglePanel(btn.key)}
                                className={`w-12 h-12 rounded-full flex items-center justify-center shadow-lg border transition-all duration-200 ${
                                    isActive
                                        ? `${btn.activeColor} text-white border-white/20 shadow-xl scale-105`
                                        : 'bg-slate-800/90 text-slate-400 border-white/10 hover:bg-slate-700 hover:text-white'
                                }`}
                                title={btn.label}
                            >
                                <Icon className="w-5 h-5" />
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Main FAB button */}
            <button
                onClick={onToggle}
                className={`w-14 h-14 rounded-full flex items-center justify-center shadow-2xl border border-white/20 transition-all duration-300 hover:scale-110 ${
                    isOpen ? 'bg-slate-800 rotate-0' : fabBg
                }`}
                style={colorMode === 'theme' && !isOpen ? { backgroundColor: accentColor } : undefined}
                title={isOpen ? 'Close menu' : 'Open panel controls'}
            >
                {isOpen ? (
                    <X className="w-6 h-6 text-white" />
                ) : (
                    <Layers className="w-6 h-6 text-white" />
                )}
            </button>
        </div>
    );
};
```

- [ ] **Step 2: Commit**

```bash
git add src/components/ui/FAB.tsx
git commit -m "feat: add FAB floating action button component"
```

---

## Task 4: Build FABController

**Files:**
- Create: `src/features/workspace/FABController.tsx`

- [ ] **Step 1: Create FABController**

The FABController manages FAB vs Classic mode. In FAB mode it renders the FAB component. In Classic mode it renders inline panel toggle triggers (thin icon strip for explorer, floating button for terminal, bottom pill for AI chat).

```typescript
import React from 'react';
import { FAB } from '../../components/ui/FAB';
import { FolderTree, Terminal, Bot } from 'lucide-react';

interface FABControllerProps {
    fabEnabled: boolean;
    fabOpen: boolean;
    onToggleFab: () => void;
    panels: {
        explorer: boolean;
        terminal: boolean;
        aiChat: boolean;
    };
    onTogglePanel: (panel: 'explorer' | 'terminal' | 'aiChat') => void;
    fabColor: 'colorful' | 'theme';
    accentColor: string;
}

export const FABController: React.FC<FABControllerProps> = ({
    fabEnabled, fabOpen, onToggleFab, panels, onTogglePanel, fabColor, accentColor
}) => {
    if (fabEnabled) {
        return (
            <FAB
                isOpen={fabOpen}
                onToggle={onToggleFab}
                panels={panels}
                onTogglePanel={onTogglePanel}
                colorMode={fabColor}
                accentColor={accentColor}
            />
        );
    }

    // Classic mode — inline triggers for collapsed panels
    // Note: The file explorer already has a built-in collapse/expand strip
    // (PanelLeftOpen icon in its header), so no Classic-mode trigger is needed for it.
    return (
        <>
            {/* Terminal floating button — bottom-right when terminal is collapsed */}
            {!panels.terminal && (
                <button
                    onClick={() => onTogglePanel('terminal')}
                    className="fixed bottom-6 right-6 z-40 w-12 h-12 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-white shadow-lg border border-emerald-400/30 flex items-center justify-center transition-all hover:scale-110"
                    title="Open Terminal (Ctrl+`)"
                >
                    <Terminal className="w-5 h-5" />
                </button>
            )}

            {/* AI Chat bottom pill — when AI chat is collapsed */}
            {!panels.aiChat && (
                <button
                    onClick={() => onTogglePanel('aiChat')}
                    className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-full bg-purple-600/90 hover:bg-purple-500 text-white shadow-lg border border-purple-400/30 flex items-center gap-2 text-sm font-medium transition-all hover:scale-105"
                    title="Open AI Chat (Ctrl+L)"
                >
                    <Bot className="w-4 h-4" />
                    AI Chat
                </button>
            )}
        </>
    );
};
```

- [ ] **Step 2: Commit**

```bash
git add src/features/workspace/FABController.tsx
git commit -m "feat: add FABController with FAB and Classic modes"
```

---

## Task 5: Add Accessories tab to WorkspaceSettings

**Files:**
- Modify: `src/features/workspace/settings/WorkspaceSettings.tsx`

- [ ] **Step 1: Add Accessories section and props**

Update `WorkspaceSettingsProps` to include:

```typescript
fabEnabled: boolean;
setFabEnabled: (enabled: boolean) => void;
fabColor: 'colorful' | 'theme';
setFabColor: (color: 'colorful' | 'theme') => void;
toastSounds: boolean;
setToastSounds: (enabled: boolean) => void;
```

Update the `activeSection` state type:
```typescript
const [activeSection, setActiveSection] = useState<'theme' | 'layout' | 'editor' | 'accessories'>('theme');
```

Add a 4th sidebar button after the Editor & Console button:
```tsx
<button onClick={() => setActiveSection('accessories')} className={`text-left px-4 py-3 rounded-xl transition-all font-medium text-sm flex items-center gap-3 ${activeSection === 'accessories' ? 'bg-blue-500/10 text-blue-400 border-blue-500/20' : 'hover:bg-white/5 opacity-70 hover:opacity-100'}`}><Layers className="w-4 h-4" /> Accessories</button>
```

Add import for `Layers` from lucide-react.

Add a 4th content section after the editor section:

```tsx
{activeSection === 'accessories' && (
    <div className="space-y-6 animate-fade-in">
        <h4 className="font-bold text-lg mb-4">Accessories</h4>

        {/* FAB Toggle */}
        <div className="flex items-center justify-between">
            <div>
                <div className="font-medium text-sm">FAB Panel Controller</div>
                <p className="text-xs opacity-60">Floating button to toggle panels (Ctrl+Shift+F)</p>
            </div>
            <button onClick={() => setFabEnabled(!fabEnabled)} className={`text-2xl transition-colors ${fabEnabled ? 'text-blue-500' : 'text-slate-500'}`}>
                {fabEnabled ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
            </button>
        </div>

        {/* FAB Color — only visible when FAB is enabled */}
        {fabEnabled && (
            <>
                <div className="h-px bg-white/10 my-2" />
                <div>
                    <div className="font-medium text-sm mb-3">FAB Color</div>
                    <div className="grid grid-cols-2 gap-3">
                        <button
                            onClick={() => setFabColor('colorful')}
                            className={`p-4 rounded-xl border-2 transition-all text-left flex items-center gap-3 ${fabColor === 'colorful' ? 'border-blue-500 bg-blue-500/10' : 'border-white/10 hover:border-white/20'}`}
                        >
                            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-blue-600 via-purple-600 to-pink-500 shrink-0" />
                            <div>
                                <div className="font-bold text-sm">Colorful</div>
                                <p className="text-[10px] opacity-60">Gradient accent</p>
                            </div>
                        </button>
                        <button
                            onClick={() => setFabColor('theme')}
                            className={`p-4 rounded-xl border-2 transition-all text-left flex items-center gap-3 ${fabColor === 'theme' ? 'border-blue-500 bg-blue-500/10' : 'border-white/10 hover:border-white/20'}`}
                        >
                            <div className="w-8 h-8 rounded-full shrink-0" style={{ backgroundColor: themeConfig.ui.accent }} />
                            <div>
                                <div className="font-bold text-sm">Follow Theme</div>
                                <p className="text-[10px] opacity-60">Match workspace</p>
                            </div>
                        </button>
                    </div>
                </div>
            </>
        )}

        <div className="h-px bg-white/10 my-2" />

        {/* Toast Sounds */}
        <div className="flex items-center justify-between">
            <div>
                <div className="font-medium text-sm">Toast Notification Sounds</div>
                <p className="text-xs opacity-60">Play sounds for join/leave notifications</p>
            </div>
            <button onClick={() => setToastSounds(!toastSounds)} className={`text-2xl transition-colors ${toastSounds ? 'text-blue-500' : 'text-slate-500'}`}>
                {toastSounds ? <ToggleRight className="w-8 h-8" /> : <ToggleLeft className="w-8 h-8" />}
            </button>
        </div>
    </div>
)}
```

- [ ] **Step 2: Verify build**

Run: `npx vite build`
Expected: Build may show warnings about missing props from WorkspaceLayout — this is expected and fixed in Task 6.

- [ ] **Step 3: Commit**

```bash
git add src/features/workspace/settings/WorkspaceSettings.tsx
git commit -m "feat: add Accessories tab to workspace settings (FAB toggle, color, toast sounds)"
```

---

## Task 6: Wire FAB + keyboard shortcuts into WorkspaceLayout

**Files:**
- Modify: `src/features/workspace/WorkspaceLayout.tsx`

This is the integration task. Changes:

1. Add state for FAB: `fabEnabled`, `fabOpen`, `fabColor`, `toastSounds`
2. Import and render `FABController`
3. Remove the standalone AI Bot icon from the header (line 488) — AI toggle is now in FAB/Classic mode
4. Wire `useKeyboardShortcut` for `Ctrl+B`, `Ctrl+\``, `Ctrl+L`, `Ctrl+Shift+F`
5. Pass new props to `WorkspaceSettings`

- [ ] **Step 1: Add FAB state and imports**

Add imports:
```typescript
import { FABController } from './FABController';
import { useKeyboardShortcut } from '../../hooks/useKeyboardShortcut';
```

Add state after existing state declarations (around line 77):
```typescript
const [fabEnabled, setFabEnabled] = useState(false);
const [fabOpen, setFabOpen] = useState(false);
const [fabColor, setFabColor] = useState<'colorful' | 'theme'>('colorful');
const [toastSounds, setToastSounds] = useState(true);
```

- [ ] **Step 2: Add keyboard shortcuts**

After the state declarations, add:
```typescript
useKeyboardShortcut([
    { key: 'b', ctrlKey: true, action: () => setIsExplorerOpen(prev => !prev) },
    { key: '`', ctrlKey: true, action: () => setIsConsoleOpen(prev => !prev) },
    { key: 'l', ctrlKey: true, action: () => setIsAiOpen(prev => !prev) },
    { key: 'F', ctrlKey: true, shiftKey: true, action: () => setFabEnabled(prev => !prev) },
]);
```

- [ ] **Step 3: Remove AI Bot icon from header**

Find and remove this line from the header (approximately line 488):
```tsx
<button onClick={() => setIsAiOpen(!isAiOpen)} className={`hidden sm:flex p-2 rounded-lg transition hover:bg-white/10 ${isAiOpen ? 'text-blue-400 bg-white/5' : ''}`} title="AI Assistant"><Bot className="w-5 h-5" /></button>
```

Remove this single `<button>` element. The AI chat toggle is now handled by FAB/Classic mode and keyboard shortcut.

- [ ] **Step 4: Add FABController to the render**

Before the closing `</div>` of the main workspace container (right before `{showSettings && (`), add:

```tsx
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
/>
```

- [ ] **Step 5: Pass new props to WorkspaceSettings**

Update the `<WorkspaceSettings>` component call to include the new Accessories props:

```tsx
{showSettings && (
    <WorkspaceSettings
        onClose={() => setShowSettings(false)}
        theme={theme}
        setTheme={setTheme}
        fontSize={fontSize}
        setFontSize={setFontSize}
        themeConfig={currentThemeConfig}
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
```

- [ ] **Step 6: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 7: Commit**

```bash
git add src/features/workspace/WorkspaceLayout.tsx
git commit -m "feat: wire FAB controller + keyboard shortcuts into workspace"
```

---

## Task 7: Final verification and cleanup

**Files:** None (verification only)

- [ ] **Step 1: Run build**

```bash
npx vite build
```

Expected: Build succeeds with no errors.

- [ ] **Step 2: Visual check list**

Start dev server and verify:
- Dashboard: click user avatar → settings modal opens (centered, not full page)
- Settings modal: left sidebar navigation works, all 6 tabs render content
- Settings modal: Sign Out button at bottom of sidebar
- Settings modal: close with X, Escape, or backdrop click
- `/settings` URL → redirects to `/` (route removed)
- Workspace: no AI Bot icon in header bar (removed)
- Workspace: user avatar dropdown still has Settings and Leave Room
- Workspace: `Ctrl+B` toggles file explorer
- Workspace: `Ctrl+\`` toggles terminal
- Workspace: `Ctrl+L` toggles AI chat
- Workspace: `Ctrl+Shift+F` toggles FAB mode on/off
- Workspace: FAB mode — floating button bottom-right, opens to show 3 panel buttons
- Workspace: Classic mode — floating terminal button, bottom AI pill (when panels are collapsed)
- Workspace Settings → Accessories tab: FAB toggle, FAB color, toast sounds

- [ ] **Step 3: Final commit**

```bash
git add src/features/settings/ src/components/ui/ src/features/workspace/ src/App.tsx
git commit -m "chore: Phase 3 complete — settings modal + FAB + workspace UI"
```
