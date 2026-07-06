# Phase 2: Auth (Clerk) + Landing Page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the slide-in auth panel with a centered custom modal supporting Clerk OAuth + dev access bypass, and rebuild the landing page with glassmorphism design, improved carousel, scroll-down feature cards, pricing section, and CTA banner.

**Architecture:** The auth system uses a dual-mode pattern: when Clerk keys are configured, `@clerk/clerk-react` handles OAuth/email flows through custom UI components (not Clerk's prebuilt components); when keys are absent and `VITE_DEV_MODE=true`, the existing localStorage mock auth is used. The `useAuth` hook interface stays identical so no consuming code changes. The landing page is rebuilt with scroll sections below the hero, using the existing `MarketingLayout` shell but with new content sections, geometric grid overlays, and glassmorphism cards.

**Tech Stack:** React 19, @clerk/clerk-react, Tailwind CSS (CDN), lucide-react (SVG icons)

**Spec:** `docs/superpowers/specs/2026-03-25-codecollab-restructure-design.md` (Sections 5 & 6)

---

## File Map

### Files to CREATE
```
src/features/auth/
  ClerkAuthProvider.tsx           # Clerk-aware AuthProvider (wraps ClerkProvider or falls back to local)
  components/
    AuthModalContent.tsx          # The centered modal UI: social buttons, email/password, dev access
src/features/landing/
  sections/
    FeaturesSection.tsx           # "Everything you need to build together" + 4 feature cards
    PricingSection.tsx            # 3-tier pricing grid (Free / Pro / Team)
    CTABanner.tsx                 # "Ready to code together?" CTA
```

### Files to MODIFY
```
src/features/auth/AuthContext.tsx           # Update interface to support Clerk + dev mode switching
src/features/auth/hooks/useAuth.ts          # Re-export from updated AuthContext
src/features/landing/sections/AuthModal.tsx  # Replace slide-in panel with centered Modal wrapper
src/features/landing/LandingPage.tsx         # Add scroll sections (features, pricing, CTA)
src/features/landing/sections/FeatureVisual.tsx  # Update carousel visuals per spec
src/components/ui/Layout.tsx                # Update MarketingLayout for full-page scrolling + smooth scroll anchors
src/App.tsx                                 # Wrap with ClerkAuthProvider when configured
```

### Files UNCHANGED
```
src/components/ui/Modal.tsx                 # Already built in Phase 1, reused by AuthModal
```

---

## Task 1: Update AuthContext for dual-mode auth

**Files:**
- Modify: `src/features/auth/AuthContext.tsx`
- Create: `src/features/auth/ClerkAuthProvider.tsx`
- Modify: `src/App.tsx`

- [ ] **Step 1: Update AuthContext interface**

Add `isDevMode` to the context type and update the provider to check `VITE_DEV_MODE`:

```typescript
// In AuthContext.tsx, add to AuthContextType:
isDevMode: boolean;
```

Update the `login` function to accept an optional `provider` parameter:

```typescript
login: (username: string, password?: string, provider?: 'google' | 'github') => Promise<void>;
```

Update the `AuthProvider` to read dev mode from env:

```typescript
import { isDevMode as checkDevMode, isClerkConfigured } from '../../lib/clerk';

// Inside AuthProvider:
const devMode = checkDevMode && !isClerkConfigured;
```

Pass `isDevMode: devMode` in the context value.

For dev mode login, update the user ID generation and set tier to 'Pro' (spec: "Dev users have access to all features — Free tier restrictions are bypassed in dev mode"):

```typescript
id: `dev-${username.toLowerCase().replace(/\s+/g, '')}-${Date.now()}`,
tier: 'Pro', // Dev users bypass tier restrictions
```

- [ ] **Step 2: Add Dev Mode indicator component**

Add a small floating badge visible when logged in via dev mode. In `src/features/auth/AuthContext.tsx`, export a `DevModeIndicator` component at the bottom of the file:

```typescript
export const DevModeIndicator = () => {
    const { user, isDevMode } = useAuth();
    if (!isDevMode || !user) return null;
    return (
        <div className="fixed bottom-4 left-4 z-[200] px-3 py-1.5 bg-amber-500/20 border border-amber-500/30 rounded-full text-amber-400 text-xs font-bold backdrop-blur-sm flex items-center gap-1.5">
            <span className="w-2 h-2 bg-amber-400 rounded-full animate-pulse" />
            Dev Mode
        </div>
    );
};
```

Then in `src/App.tsx`, render `<DevModeIndicator />` inside the router, after `<AppRoutes />`:

```typescript
import { DevModeIndicator } from './features/auth/AuthContext';
// ...
<HashRouter>
    <AppRoutes />
    <DevModeIndicator />
</HashRouter>
```

- [ ] **Step 3: Create ClerkAuthProvider**

Create `src/features/auth/ClerkAuthProvider.tsx`:

```typescript
import React from 'react';
import { isClerkConfigured, CLERK_PUBLISHABLE_KEY } from '../../lib/clerk';
import { ClerkProvider } from '@clerk/clerk-react';

/**
 * Wraps the app with ClerkProvider when Clerk is configured.
 * Falls through to the existing AuthProvider (dev mode / local auth) when not.
 * Note: @clerk/clerk-react is a declared dependency. When Clerk keys are absent,
 * ClerkProvider simply won't initialize any auth — the tree-shaker keeps the
 * import but it's a no-op at runtime since we skip rendering it.
 */
export const ClerkAuthProvider = ({ children }: { children: React.ReactNode }) => {
    if (!isClerkConfigured) {
        return <>{children}</>;
    }

    return (
        <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY}>
            {children}
        </ClerkProvider>
    );
};
```

- [ ] **Step 4: Update App.tsx to wrap with ClerkAuthProvider + DevModeIndicator**

```typescript
import { ClerkAuthProvider } from './features/auth/ClerkAuthProvider';
import { DevModeIndicator } from './features/auth/AuthContext';

export default function App() {
    return (
        <ClerkAuthProvider>
            <AuthProvider>
                <SocketProvider>
                    <HashRouter>
                        <AppRoutes />
                        <DevModeIndicator />
                    </HashRouter>
                </SocketProvider>
            </AuthProvider>
        </ClerkAuthProvider>
    );
}
```

- [ ] **Step 5: Verify dev mode still works**

Run: `npx vite build`
Expected: Build succeeds. The app should still function identically in dev mode since `VITE_DEV_MODE=true` and no Clerk keys are set.

- [ ] **Step 6: Commit**

```bash
git add src/features/auth/ src/App.tsx
git commit -m "feat: add dual-mode auth (Clerk + dev mode) with ClerkAuthProvider"
```

---

## Task 2: Build custom auth modal UI

**Files:**
- Create: `src/features/auth/components/AuthModalContent.tsx`
- Modify: `src/features/landing/sections/AuthModal.tsx`

- [ ] **Step 1: Create AuthModalContent**

Create `src/features/auth/components/AuthModalContent.tsx` — the centered modal content:

```typescript
import React, { useState } from 'react';
import { Github, Loader2, User, Mail, Lock, X, Zap } from 'lucide-react';

interface AuthModalContentProps {
    onClose: () => void;
    onLogin: (username: string, password?: string) => Promise<void>;
    onSocialLogin?: (provider: 'google' | 'github') => void;
    isDevMode: boolean;
}

export const AuthModalContent: React.FC<AuthModalContentProps> = ({
    onClose, onLogin, onSocialLogin, isDevMode
}) => {
    const [mode, setMode] = useState<'login' | 'signup'>('login');
    const [isLoading, setIsLoading] = useState(false);
    const [showDevInput, setShowDevInput] = useState(false);
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [devName, setDevName] = useState('');

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsLoading(true);
        try {
            await onLogin(email || username, password);
        } finally {
            setIsLoading(false);
        }
    };

    const handleDevLogin = async () => {
        if (!devName.trim()) return;
        setIsLoading(true);
        try {
            await onLogin(devName);
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl p-8 w-full max-w-md relative">
            {/* Close button */}
            <button
                onClick={onClose}
                className="absolute top-4 right-4 text-slate-400 hover:text-white transition p-2 rounded-full hover:bg-white/10"
            >
                <X className="w-5 h-5" />
            </button>

            {/* Header */}
            <div className="mb-8 text-center">
                <h2 className="text-3xl font-bold text-white mb-2">
                    {mode === 'login' ? 'Welcome Back' : 'Get Started'}
                </h2>
                <p className="text-slate-400">
                    {mode === 'login' ? 'Continue your coding journey.' : 'Join the community today.'}
                </p>
            </div>

            {/* Social login buttons */}
            <div className="space-y-3 mb-6">
                <button
                    onClick={() => onSocialLogin?.('google')}
                    className="w-full bg-white text-slate-900 font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-3 hover:bg-slate-100 transition shadow-lg"
                >
                    <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden="true">
                        <path d="M20.1004 12.308c0-.623-.053-1.22-.156-1.802H12.0004v3.408h4.545c-.196 1.056-.793 1.95-1.69 2.55v2.118h2.735c1.6-1.472 2.51-3.642 2.51-6.274Z" fill="#4285F4"/>
                        <path d="M12.0003 20.45c2.2783 0 4.19-1.2766 5.5867-2.5666l-2.735-2.1183c-.755.5067-1.7217.8067-2.8517.8067-2.1983 0-4.06-1.485-4.7233-3.4834H4.417v2.1884C5.8087 18.0383 8.7087 20.45 12.0003 20.45Z" fill="#34A853"/>
                        <path d="M7.277 13.0883c-.1684-.505-.265-1.045-.265-1.6033 0-.5584.0966-1.0984.265-1.6034V7.6933H4.417c-.5884 1.1717-.925 2.4934-.925 3.8767 0 1.3833.3366 2.705.925 3.8766l2.86-2.3583Z" fill="#FBBC05"/>
                        <path d="M12.0003 6.9c1.2383 0 2.35.4267 3.225 1.2617l2.42-2.42C16.1837 4.3667 14.272 3.55 12.0003 3.55c-3.2916 0-6.1916 2.4117-7.5833 5.1433l2.86 2.3584c.6633-1.9984 2.525-3.4834 4.7233-3.4834Z" fill="#EA4335"/>
                    </svg>
                    Continue with Google
                </button>
                <button
                    onClick={() => onSocialLogin?.('github')}
                    className="w-full bg-[#24292e] text-white font-bold py-3 px-4 rounded-xl flex items-center justify-center gap-3 hover:bg-[#2f363d] transition shadow-lg border border-white/10"
                >
                    <Github className="w-5 h-5" />
                    Continue with GitHub
                </button>
            </div>

            {/* Divider */}
            <div className="relative mb-6">
                <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-700"></div>
                </div>
                <div className="relative flex justify-center text-sm">
                    <span className="px-3 bg-[#0f172a] text-slate-500 uppercase tracking-wide font-semibold text-xs">
                        Or with email
                    </span>
                </div>
            </div>

            {/* Email/password form */}
            <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Email</label>
                    <div className="relative">
                        <Mail className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                        <input
                            type="email"
                            placeholder="you@example.com"
                            className="w-full bg-slate-900/50 border border-slate-700 focus:border-blue-500 rounded-xl px-4 py-3 pl-11 text-white outline-none transition-all placeholder:text-slate-600"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                        />
                    </div>
                </div>
                <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Password</label>
                    <div className="relative">
                        <Lock className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                        <input
                            type="password"
                            placeholder="••••••••"
                            className="w-full bg-slate-900/50 border border-slate-700 focus:border-blue-500 rounded-xl px-4 py-3 pl-11 text-white outline-none transition-all placeholder:text-slate-600"
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                        />
                    </div>
                </div>
                {mode === 'signup' && (
                    <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Confirm Password</label>
                        <div className="relative">
                            <Lock className="absolute left-4 top-3.5 w-4 h-4 text-slate-500" />
                            <input
                                type="password"
                                placeholder="••••••••"
                                className="w-full bg-slate-900/50 border border-slate-700 focus:border-blue-500 rounded-xl px-4 py-3 pl-11 text-white outline-none transition-all placeholder:text-slate-600"
                                required
                                value={confirmPassword}
                                onChange={(e) => setConfirmPassword(e.target.value)}
                            />
                        </div>
                    </div>
                )}
                <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold py-3.5 rounded-xl transition shadow-lg shadow-blue-500/25 flex items-center justify-center gap-2 disabled:opacity-70 disabled:cursor-not-allowed"
                >
                    {isLoading ? (
                        <><Loader2 className="w-5 h-5 animate-spin" /> Authenticating...</>
                    ) : (
                        mode === 'login' ? 'Log In' : 'Create Account'
                    )}
                </button>
            </form>

            {/* Toggle login/signup */}
            <div className="mt-6 text-center">
                <p className="text-slate-400 text-sm">
                    {mode === 'login' ? "New here? " : "Already have an account? "}
                    <button
                        onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
                        className="text-blue-400 hover:text-blue-300 font-bold ml-1 hover:underline"
                    >
                        {mode === 'login' ? 'Create an account' : 'Log in'}
                    </button>
                </p>
            </div>

            {/* Dev Access — only when VITE_DEV_MODE=true and no Clerk */}
            {isDevMode && (
                <div className="mt-6 pt-6 border-t border-slate-700/50">
                    {!showDevInput ? (
                        <button
                            onClick={() => setShowDevInput(true)}
                            className="w-full flex items-center justify-center gap-2 text-amber-400/70 hover:text-amber-400 text-sm font-medium transition py-2"
                        >
                            <Zap className="w-4 h-4" />
                            Dev Access
                        </button>
                    ) : (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
                                <Zap className="w-3 h-3" />
                                Dev Mode — No Authentication
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    placeholder="Enter any username"
                                    className="flex-1 bg-amber-500/10 border border-amber-500/30 focus:border-amber-500 rounded-xl px-4 py-2.5 text-white outline-none transition-all placeholder:text-amber-500/40 text-sm"
                                    value={devName}
                                    onChange={(e) => setDevName(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && handleDevLogin()}
                                    autoFocus
                                />
                                <button
                                    onClick={handleDevLogin}
                                    disabled={!devName.trim() || isLoading}
                                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-black font-bold rounded-xl transition disabled:opacity-50 text-sm"
                                >
                                    {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Go'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
```

- [ ] **Step 2: Replace AuthModal with centered Modal**

Replace `src/features/landing/sections/AuthModal.tsx`:

```typescript
import React from 'react';
import { Modal } from '../../../components/ui/Modal';
import { AuthModalContent } from '../../auth/components/AuthModalContent';
import { isDevMode, isClerkConfigured } from '../../../lib/clerk';

interface AuthModalProps {
    isOpen: boolean;
    onClose: () => void;
    onLogin: (username: string, password?: string) => Promise<void>;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onLogin }) => {
    const handleSocialLogin = (provider: 'google' | 'github') => {
        if (isClerkConfigured) {
            // In Phase 4, this will trigger Clerk's OAuth flow
            console.info(`[Auth] Would trigger Clerk ${provider} OAuth`);
        }
    };

    return (
        <Modal isOpen={isOpen} onClose={onClose} maxWidth="max-w-md">
            <AuthModalContent
                onClose={onClose}
                onLogin={onLogin}
                onSocialLogin={handleSocialLogin}
                isDevMode={isDevMode && !isClerkConfigured}
            />
        </Modal>
    );
};
```

- [ ] **Step 3: Update LandingPage to use new AuthModal interface**

In `src/features/landing/LandingPage.tsx`, change:

```typescript
// Old:
{showAuth && <AuthModal onClose={() => setShowAuth(false)} onLogin={handleLogin} />}

// New:
<AuthModal isOpen={showAuth} onClose={() => setShowAuth(false)} onLogin={handleLogin} />
```

Remove the conditional rendering `{showAuth &&` — the Modal component handles visibility internally via `isOpen`.

- [ ] **Step 4: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/features/auth/components/ src/features/landing/
git commit -m "feat: replace slide-in auth with centered modal + dev access"
```

---

## Task 3: Update carousel visuals

**Files:**
- Modify: `src/features/landing/sections/FeatureVisual.tsx`

The carousel visuals need to match the spec and NOT repeat the feature card content. The spec defines:

1. **Collaboration** — Code editor with two cursors (Alex/yellow, Sarah/green)
2. **Whiteboard** — White canvas with dot grid, shapes connected by arrows, animated pencil
3. **AI Review** — Split view: code left with red highlight, AI chat right with suggestion
4. **Mock Interview** — Two user icons flanking center code card, floating timer, terminal badge

- [ ] **Step 1: Update FEATURES array**

Update descriptions to be carousel-specific (not repeating feature card text):

```typescript
export const FEATURES = [
    {
        id: 0,
        title: "Real-Time Collaboration",
        desc: "See teammates type in real-time with live cursors.",
        icon: <Users className="w-5 h-5" />,
        color: "text-blue-400",
        bg: "bg-blue-500/20",
    },
    {
        id: 1,
        title: "Interactive Whiteboard",
        desc: "Sketch architecture diagrams before writing code.",
        icon: <PenTool className="w-5 h-5" />,
        color: "text-purple-400",
        bg: "bg-purple-500/20",
    },
    {
        id: 2,
        title: "AI Code Review",
        desc: "Get instant optimization suggestions inline.",
        icon: <Bot className="w-5 h-5" />,
        color: "text-green-400",
        bg: "bg-green-500/20",
    },
    {
        id: 3,
        title: "Mock Interviews",
        desc: "Practice coding interviews with a timer and split view.",
        icon: <Video className="w-5 h-5" />,
        color: "text-amber-400",
        bg: "bg-amber-500/20",
    }
];
```

- [ ] **Step 2: Update FeatureVisual case 2 (AI Review)**

Replace case 2 with a split-view layout — code on the left with a red-highlighted inefficiency line, AI chat on the right with "Optimization Found" suggestion and Apply/Dismiss buttons:

```tsx
case 2:
    return (
        <div className="w-full h-full flex gap-2 p-3">
            {/* Code side */}
            <div className="flex-1 bg-[#0d1117] rounded-lg p-3 font-mono text-[10px] leading-relaxed overflow-hidden border border-white/5">
                <div className="flex items-center gap-2 mb-3">
                    <div className="flex gap-1">
                        <span className="w-2.5 h-2.5 rounded-full bg-red-500/70" />
                        <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/70" />
                        <span className="w-2.5 h-2.5 rounded-full bg-green-500/70" />
                    </div>
                    <span className="text-slate-500 text-[9px]">utils.ts</span>
                </div>
                <div className="text-slate-400">
                    <div><span className="text-purple-400">function</span> <span className="text-blue-300">processItems</span>(items) {'{'}</div>
                    <div className="pl-4"><span className="text-purple-400">const</span> result = [];</div>
                    <div className="pl-4 bg-red-500/15 border-l-2 border-red-500 -ml-1 pl-5">
                        <span className="text-purple-400">for</span> (<span className="text-purple-400">let</span> i = 0; i {'<'} items.length; i++) {'{'}
                    </div>
                    <div className="pl-8 bg-red-500/10"><span className="text-purple-400">for</span> (<span className="text-purple-400">let</span> j = 0; j {'<'} items.length; j++) {'{'}</div>
                    <div className="pl-12 bg-red-500/10">result.push(items[i] + items[j]);</div>
                    <div className="pl-8 bg-red-500/10">{'}'}</div>
                    <div className="pl-4 bg-red-500/10">{'}'}</div>
                    <div className="pl-4"><span className="text-purple-400">return</span> result;</div>
                    <div>{'}'}</div>
                </div>
            </div>
            {/* AI chat side */}
            <div className="w-[45%] bg-[#0d1117] rounded-lg p-3 border border-white/5 flex flex-col">
                <div className="flex items-center gap-2 mb-3">
                    <div className="w-5 h-5 rounded-full bg-green-500/20 flex items-center justify-center">
                        <Bot className="w-3 h-3 text-green-400" />
                    </div>
                    <span className="text-green-400 text-[10px] font-bold">AI Review</span>
                </div>
                <div className="bg-green-500/10 border border-green-500/20 rounded-lg p-2.5 mb-3">
                    <div className="text-green-400 text-[10px] font-bold mb-1">Optimization Found</div>
                    <p className="text-slate-300 text-[9px] leading-relaxed">
                        O(n²) nested loop detected. Use a <span className="text-green-300 font-mono">Map</span> for O(n) lookup instead of inner loop.
                    </p>
                </div>
                <div className="flex gap-2 mt-auto">
                    <button className="flex-1 bg-green-500/20 text-green-400 text-[9px] font-bold py-1.5 rounded-md border border-green-500/30">Apply Fix</button>
                    <button className="flex-1 bg-white/5 text-slate-400 text-[9px] font-bold py-1.5 rounded-md border border-white/10">Dismiss</button>
                </div>
            </div>
        </div>
    );
```

- [ ] **Step 3: Update FeatureVisual case 3 (Mock Interview)**

Replace case 3 with two user avatars flanking a center code card, floating timer top-right, terminal badge bottom-left:

```tsx
case 3:
    return (
        <div className="w-full h-full relative p-4 flex items-center justify-center gap-4">
            {/* Floating timer — top-right */}
            <div className="absolute top-3 right-3 bg-amber-500/20 border border-amber-500/30 rounded-lg px-3 py-1.5 flex items-center gap-2">
                <Clock className="w-3 h-3 text-amber-400" />
                <span className="text-amber-400 font-mono text-xs font-bold">23:45</span>
            </div>

            {/* Floating terminal badge — bottom-left */}
            <div className="absolute bottom-3 left-3 bg-emerald-500/20 border border-emerald-500/30 rounded-lg px-3 py-1.5 flex items-center gap-2">
                <Terminal className="w-3 h-3 text-emerald-400" />
                <span className="text-emerald-400 text-[9px] font-bold">Console Ready</span>
            </div>

            {/* You — left avatar */}
            <div className="flex flex-col items-center gap-2">
                <div className="w-12 h-12 rounded-full bg-blue-500/20 border-2 border-blue-500/40 flex items-center justify-center">
                    <User className="w-6 h-6 text-blue-400" />
                </div>
                <span className="text-blue-400 text-[10px] font-bold">You</span>
            </div>

            {/* Center code card */}
            <div className="flex-1 max-w-[200px] bg-[#0d1117] rounded-xl border border-white/10 p-4">
                <div className="text-[10px] text-slate-500 mb-2 font-bold uppercase tracking-wider">Problem</div>
                <div className="text-white text-sm font-bold mb-3">Reverse a Linked List</div>
                <div className="font-mono text-[9px] text-slate-400 leading-relaxed">
                    <div><span className="text-purple-400">function</span> <span className="text-blue-300">reverse</span>(head) {'{'}</div>
                    <div className="pl-3"><span className="text-purple-400">let</span> prev = <span className="text-orange-300">null</span>;</div>
                    <div className="pl-3"><span className="text-purple-400">let</span> curr = head;<span className="inline-block w-[2px] h-3 bg-white/70 animate-pulse ml-0.5" /></div>
                    <div className="pl-3 text-slate-600">// ...</div>
                    <div>{'}'}</div>
                </div>
            </div>

            {/* Interviewer — right avatar */}
            <div className="flex flex-col items-center gap-2">
                <div className="w-12 h-12 rounded-full bg-purple-500/20 border-2 border-purple-500/40 flex items-center justify-center">
                    <User className="w-6 h-6 text-purple-400" />
                </div>
                <span className="text-purple-400 text-[10px] font-bold">Interviewer</span>
            </div>
        </div>
    );
```

Note: Import `Bot`, `Clock`, `Terminal`, `User` from lucide-react at the top of the file.

- [ ] **Step 4: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/features/landing/sections/FeatureVisual.tsx
git commit -m "feat: update carousel visuals to match spec (AI review, mock interview)"
```

---

## Task 4: Add carousel behavior + transition improvements

**Files:**
- Modify: `src/features/landing/LandingPage.tsx`

- [ ] **Step 1: Update auto-rotate to pause on hover and hidden tab**

Add a `resetKey` counter to force interval restarts on indicator click:

```typescript
const [isPaused, setIsPaused] = useState(false);
const [resetKey, setResetKey] = useState(0);

useEffect(() => {
    if (isPaused) return;

    const interval = setInterval(() => {
        setActiveFeature((prev) => (prev + 1) % FEATURES.length);
    }, 4000); // Spec says 4s

    // Pause when tab not visible
    const handleVisibility = () => {
        if (document.hidden) {
            clearInterval(interval);
        }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibility);
    };
}, [isPaused, resetKey]);
```

- [ ] **Step 2: Add hover handlers to carousel container**

```tsx
<div
    className="..."
    onMouseEnter={() => setIsPaused(true)}
    onMouseLeave={() => setIsPaused(false)}
>
```

- [ ] **Step 3: Update indicator click to reset timer**

Use `resetKey` increment to force the `useEffect` to restart the interval:

```tsx
onClick={() => {
    setActiveFeature(idx);
    setResetKey((k) => k + 1); // forces interval restart
}}
```

- [ ] **Step 4: Add scale+opacity carousel transition**

The spec requires "Transitions use a scale+opacity animation (0.6s cubic-bezier)." Update the carousel visual wrapper to use a `key` prop and inline transition styles:

```tsx
<div
    key={activeFeature}
    className="w-full h-full"
    style={{
        animation: 'carouselIn 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards',
    }}
>
    <FeatureVisual index={activeFeature} />
</div>
```

Add a `<style>` tag inside the component (or in `index.html`) for the keyframe:

```tsx
<style>{`
    @keyframes carouselIn {
        from { opacity: 0; transform: scale(0.92); }
        to   { opacity: 1; transform: scale(1); }
    }
`}</style>
```

- [ ] **Step 5: Commit**

```bash
git add src/features/landing/LandingPage.tsx
git commit -m "feat: carousel pauses on hover/hidden tab, click resets timer, scale+opacity transition"
```

---

## Task 5: Build Features section

**Files:**
- Create: `src/features/landing/sections/FeaturesSection.tsx`

- [ ] **Step 1: Create FeaturesSection**

This is the "Everything you need to build together" section with 4 horizontal compact glass cards. SVG icons (not emojis), adaptive coloring.

```typescript
import React from 'react';
import { Users, PenTool, Bot, MonitorPlay } from 'lucide-react';

const FEATURE_CARDS = [
    {
        title: 'Real-Time Collaboration',
        description: 'Code with your team in real-time with < 30ms latency. See live cursors, selections, and edits from every participant.',
        icon: Users,
        color: '#60a5fa', // Blue
    },
    {
        title: 'Interactive Whiteboard',
        description: 'Sketch architecture diagrams, flowcharts, and wireframes on an infinite canvas before writing a single line of code.',
        icon: PenTool,
        color: '#a78bfa', // Purple
    },
    {
        title: 'AI-Powered Reviews',
        description: 'Get instant code analysis, optimization suggestions, and refactoring recommendations powered by AI.',
        icon: Bot,
        color: '#4ade80', // Green
    },
    {
        title: 'Mock Interviews',
        description: 'Practice coding interviews with peers or AI. Timed sessions with split-screen code editor and interviewer view.',
        icon: MonitorPlay,
        color: '#fbbf24', // Amber
    },
];

export const FeaturesSection = () => {
    return (
        <section id="features" className="py-24 px-6 relative">
            {/* Geometric grid overlay */}
            <div className="absolute inset-0 opacity-[0.03]" style={{
                backgroundImage: `linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px),
                linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)`,
                backgroundSize: '60px 60px'
            }} />

            <div className="max-w-6xl mx-auto relative z-10">
                {/* Header */}
                <div className="text-center mb-16">
                    <h2 className="text-4xl md:text-5xl font-bold text-white mb-4 tracking-tight">
                        Everything you need to build together
                    </h2>
                    <p className="text-slate-400 text-lg max-w-2xl mx-auto">
                        A complete collaborative development environment with real-time editing, AI assistance, and interview tools.
                    </p>
                </div>

                {/* 4 horizontal cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {FEATURE_CARDS.map((card) => (
                        <div
                            key={card.title}
                            className="group bg-white/[0.03] backdrop-blur-sm border border-white/[0.06] rounded-2xl p-5 hover:bg-white/[0.06] hover:border-white/[0.12] transition-all duration-300"
                        >
                            <div
                                className="w-10 h-10 rounded-xl flex items-center justify-center mb-4"
                                style={{ backgroundColor: `${card.color}15` }}
                            >
                                <card.icon className="w-5 h-5" style={{ color: card.color }} />
                            </div>
                            <h3 className="text-white font-bold text-sm mb-2">{card.title}</h3>
                            <p className="text-slate-400 text-xs leading-relaxed">{card.description}</p>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};
```

- [ ] **Step 2: Commit**

```bash
git add src/features/landing/sections/FeaturesSection.tsx
git commit -m "feat: add Features section with 4 glass cards and SVG icons"
```

---

## Task 6: Build Pricing section

**Files:**
- Create: `src/features/landing/sections/PricingSection.tsx`

- [ ] **Step 1: Create PricingSection**

3-tier pricing grid (Free / Pro highlighted / Team):

```typescript
import React from 'react';
import { Check } from 'lucide-react';

const PLANS = [
    {
        name: 'Free',
        price: '$0',
        period: 'forever',
        description: 'Perfect for learning and solo projects.',
        features: [
            'Unlimited playgrounds',
            '3 collab rooms',
            'Community support',
            'Basic code execution',
        ],
        cta: 'Get Started',
        highlighted: false,
    },
    {
        name: 'Pro',
        price: '$12',
        period: '/month',
        description: 'For developers who want more power.',
        features: [
            'Unlimited collab rooms',
            'AI code reviews',
            'Priority execution',
            'Custom themes',
            'Advanced analytics',
        ],
        cta: 'Start Free Trial',
        highlighted: true,
    },
    {
        name: 'Team',
        price: '$29',
        period: '/seat/month',
        description: 'For teams building together.',
        features: [
            'Everything in Pro',
            'Team management',
            'Mock interview suite',
            'SSO & admin controls',
            'Dedicated support',
            'Custom integrations',
        ],
        cta: 'Contact Sales',
        highlighted: false,
    },
];

export const PricingSection = () => {
    return (
        <section id="pricing" className="py-24 px-6 relative">
            <div className="max-w-5xl mx-auto relative z-10">
                <div className="text-center mb-16">
                    <h2 className="text-4xl md:text-5xl font-bold text-white mb-4 tracking-tight">
                        Simple, transparent pricing
                    </h2>
                    <p className="text-slate-400 text-lg max-w-xl mx-auto">
                        Start free. Upgrade when you need more.
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {PLANS.map((plan) => (
                        <div
                            key={plan.name}
                            className={`rounded-2xl p-6 border transition-all duration-300 relative ${
                                plan.highlighted
                                    ? 'bg-gradient-to-b from-blue-600/20 to-indigo-600/10 border-blue-500/30 shadow-[0_0_40px_rgba(59,130,246,0.15)]'
                                    : 'bg-white/[0.03] border-white/[0.06] hover:border-white/[0.12]'
                            }`}
                        >
                            {plan.highlighted && (
                                <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 bg-blue-500 text-white text-xs font-bold rounded-full">
                                    Most Popular
                                </div>
                            )}
                            <div className="mb-6">
                                <h3 className="text-white font-bold text-lg mb-1">{plan.name}</h3>
                                <p className="text-slate-400 text-sm">{plan.description}</p>
                            </div>
                            <div className="flex items-baseline gap-1 mb-6">
                                <span className="text-4xl font-bold text-white">{plan.price}</span>
                                <span className="text-slate-400 text-sm">{plan.period}</span>
                            </div>
                            <ul className="space-y-3 mb-8">
                                {plan.features.map((feature) => (
                                    <li key={feature} className="flex items-center gap-2 text-sm text-slate-300">
                                        <Check className="w-4 h-4 text-blue-400 shrink-0" />
                                        {feature}
                                    </li>
                                ))}
                            </ul>
                            <button
                                className={`w-full py-3 rounded-xl font-bold text-sm transition ${
                                    plan.highlighted
                                        ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/25'
                                        : 'bg-white/5 hover:bg-white/10 text-white border border-white/10'
                                }`}
                            >
                                {plan.cta}
                            </button>
                        </div>
                    ))}
                </div>
            </div>
        </section>
    );
};
```

- [ ] **Step 2: Commit**

```bash
git add src/features/landing/sections/PricingSection.tsx
git commit -m "feat: add Pricing section with 3-tier grid"
```

---

## Task 7: Build CTA banner

**Files:**
- Create: `src/features/landing/sections/CTABanner.tsx`

- [ ] **Step 1: Create CTABanner**

```typescript
import React from 'react';
import { ArrowRight } from 'lucide-react';

interface CTABannerProps {
    onOpenAuth: () => void;
}

export const CTABanner: React.FC<CTABannerProps> = ({ onOpenAuth }) => {
    return (
        <section className="py-24 px-6 relative">
            <div className="max-w-4xl mx-auto relative z-10">
                <div className="bg-gradient-to-r from-blue-600/20 to-indigo-600/20 backdrop-blur-xl border border-blue-500/20 rounded-3xl p-12 text-center relative overflow-hidden">
                    {/* Glow effects */}
                    <div className="absolute top-0 left-1/4 w-64 h-64 bg-blue-500/20 rounded-full blur-[80px]" />
                    <div className="absolute bottom-0 right-1/4 w-64 h-64 bg-indigo-500/20 rounded-full blur-[80px]" />

                    <div className="relative z-10">
                        <h2 className="text-3xl md:text-4xl font-bold text-white mb-4 tracking-tight">
                            Ready to code together?
                        </h2>
                        <p className="text-slate-300 text-lg mb-8 max-w-xl mx-auto">
                            Join thousands of developers collaborating in real-time.
                        </p>
                        <button
                            onClick={onOpenAuth}
                            className="px-8 py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-full font-bold text-lg shadow-[0_0_30px_rgba(59,130,246,0.4)] hover:shadow-[0_0_50px_rgba(59,130,246,0.6)] transition transform hover:-translate-y-1 inline-flex items-center gap-2 hover:brightness-110"
                        >
                            Get Started Free <ArrowRight className="w-5 h-5" />
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
};
```

- [ ] **Step 2: Commit**

```bash
git add src/features/landing/sections/CTABanner.tsx
git commit -m "feat: add CTA banner section"
```

---

## Task 8: Assemble landing page with scroll sections

**Files:**
- Modify: `src/features/landing/LandingPage.tsx`
- Modify: `src/components/ui/Layout.tsx`

- [ ] **Step 1: Update MarketingLayout for full scrolling**

In `src/components/ui/Layout.tsx`, update the `<main>` tag in `MarketingLayout` to allow full-width scroll sections (remove `max-w-7xl` from main, keep it only for hero):

```typescript
<main className="flex-grow flex flex-col relative z-10 w-full">
    {children}
</main>
```

Add smooth scroll CSS behavior by adding to the `<div>` wrapper:

```typescript
<div className="min-h-screen flex flex-col bg-[#0f172a] text-white font-sans relative selection:bg-blue-500/30 overflow-x-hidden scroll-smooth">
```

- [ ] **Step 2: Add geometric grid overlay to MarketingLayout**

Add a subtle geometric grid behind the entire page:

```tsx
{/* Geometric grid overlay */}
<div className="fixed inset-0 opacity-[0.02] pointer-events-none z-0" style={{
    backgroundImage: `linear-gradient(rgba(255,255,255,0.15) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.15) 1px, transparent 1px)`,
    backgroundSize: '80px 80px'
}} />
```

- [ ] **Step 3: Update LandingPage to include scroll sections**

Import the new sections and add them below the hero:

```typescript
import { FeaturesSection } from './sections/FeaturesSection';
import { PricingSection } from './sections/PricingSection';
import { CTABanner } from './sections/CTABanner';
```

Wrap the hero content in a `max-w-7xl` container and add scroll sections after:

```tsx
return (
    <MarketingLayout onOpenAuth={() => setShowAuth(true)}>
        {/* Hero — constrained width */}
        <div className="flex-1 flex flex-col md:flex-row items-center justify-center w-full max-w-7xl mx-auto px-6 gap-12 lg:gap-24 py-12 md:py-0 min-h-[calc(100vh-5rem)]">
            {/* ... existing hero content ... */}
        </div>

        {/* Scroll sections — full width */}
        <FeaturesSection />
        <PricingSection />
        <CTABanner onOpenAuth={() => setShowAuth(true)} />

        <AuthModal isOpen={showAuth} onClose={() => setShowAuth(false)} onLogin={handleLogin} />
    </MarketingLayout>
);
```

- [ ] **Step 4: Verify build**

Run: `npx vite build`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add src/features/landing/ src/components/ui/Layout.tsx
git commit -m "feat: assemble landing page with features, pricing, CTA sections"
```

---

## Task 9: Final verification and cleanup

**Files:** None (verification only)

- [ ] **Step 1: Run build**

```bash
npx vite build
```

Expected: Build succeeds with no errors.

- [ ] **Step 2: Visual check list**

Start dev server and verify:
- Landing page hero renders with carousel
- Carousel auto-rotates every 4s, pauses on hover
- Scroll down → Features section with 4 cards visible
- Continue scroll → Pricing section with 3 tiers
- Continue scroll → CTA banner
- Click "Get Started" or "Log In" → centered auth modal opens
- Auth modal has social buttons, email/password, toggle login/signup
- Dev Access button visible at bottom of auth modal
- Type username in dev access → logs in → redirects to dashboard
- Close modal with X or Escape or backdrop click
- Navbar Features/Pricing links smooth-scroll to sections

- [ ] **Step 3: Final commit**

```bash
git add src/features/auth/ src/features/landing/ src/components/ui/ src/App.tsx
git commit -m "chore: Phase 2 complete — auth modal + landing page redesign"
```
