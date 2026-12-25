import React, { createContext, useContext, useState, ReactNode, useCallback } from 'react';
import { User, UserTier } from '../../types';
import { isDevMode as checkDevMode, isClerkConfigured } from '../../lib/clerk';
import { normalizeAppTheme } from '../../lib/appTheme';
import { signOutOfProvider } from './tokenBridge';

interface AuthContextType {
  isAuthReady: boolean;
  user: User | null;
  isAuthenticated: boolean;
  isDevMode: boolean;
  login: (username: string, password?: string) => Promise<void>;
  logout: () => void;
  updateTier: (tier: UserTier) => void;
  updateProfile: (data: Partial<User>) => void;
  // Clerk hydration hook (ledger 3): lets ClerkUserSync push a Clerk-derived
  // user into AuthContext without going through the dev `login()` flow.
  setSessionUser: (u: User | null) => void;
}

// Persist to localStorage only for dev-mode users (id starts with 'dev-').
// Clerk is the source of truth for Clerk-derived users on reload — ClerkUserSync
// re-hydrates from Clerk + /api/profile on mount, so persisting a Clerk user's
// snapshot here would let it go stale (or leak into a dev-mode session).
function persistIfDev(u: User) {
  if (u.id.startsWith('dev-')) {
    localStorage.setItem('codecollab_auth', JSON.stringify(u));
  }
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children?: ReactNode }) => {
  const [isAuthReady, setIsAuthReady] = useState(!isClerkConfigured);
  const [user, setUser] = useState<User | null>(() => {
    // Hydrate local development identity before the first router render. Doing
    // this in an effect makes protected deep links briefly look signed out and
    // redirects /account or /challenges to the dashboard.
    if (isClerkConfigured || !checkDevMode) return null;
    try {
      const stored = localStorage.getItem('codecollab_auth');
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      if (typeof parsed?.id === 'string' && parsed.id.startsWith('dev-')) {
        return { ...parsed, dashboardTheme: normalizeAppTheme(parsed.dashboardTheme) };
      }
      localStorage.removeItem('codecollab_auth');
    } catch {
      localStorage.removeItem('codecollab_auth');
    }
    return null;
  });
  const devMode = checkDevMode && !isClerkConfigured;

  const login = async (username: string, _password?: string) => {
            if (!devMode) throw new Error('Local login is disabled outside development mode.');
            const devPlan = localStorage.getItem('codecollab_dev_plan');
            const newUser: User = {
                id: `dev-${username.toLowerCase().replace(/\s+/g, '')}-${Date.now()}`,
                name: username,
                username: username.toLowerCase().replace(/\s+/g, ''),
                email: `${username.toLowerCase().replace(/\s+/g, '.')}@codecollab.dev`,
                avatar: '',
                tier: devPlan === 'free' ? 'Free' : 'Pro',
                dashboardTheme: 'Light',
                preferences: {
                    editorTheme: 'vs-dark',
                    cursorColor: '#3b82f6',
                    cursorMapping: {
                        host: '#3b82f6',
                        participant1: '#ef4444',
                        participant2: '#10b981',
                        participant3: '#f59e0b',
                    },
                    notifications: {
                        joinRoom: true,
                        runCode: false,
                        typingIndicators: true,
                        hostAccept: false,
                    },
                    showStatusBar: true
                }
            };

            setUser(newUser);
            persistIfDev(newUser);
  };

  const logout = () => {
    const previous = user;
    setUser(null);
    localStorage.removeItem('codecollab_auth');
    // Clearing local state alone leaves the Clerk session alive, and a reload would sign
    // the user straight back in. If ending it fails, show that they are still signed in.
    signOutOfProvider().catch((err) => {
      console.error('[Auth] sign-out failed', err);
      setUser(previous);
    });
  };

  const updateTier = (tier: UserTier) => {
    if (user) {
      const updated = { ...user, tier };
      if (updated.billing) updated.billing.currentPlan = tier;
      setUser(updated);
      persistIfDev(updated);
    }
  };

  const updateProfile = (data: Partial<User>) => {
    if (user) {
      const updated = { ...user, ...data };
      if (data.preferences) {
          updated.preferences = { ...user.preferences, ...data.preferences } as any;
      }
      setUser(updated);
      persistIfDev(updated);
    }
  };

  // Stable identity: ClerkUserSync lists this in an effect dep array. An unmemoized
  // function would get a new identity every render, re-firing that effect → a new
  // setUser → re-render → new identity → an infinite /api/profile loop for a
  // signed-in Clerk user. useCallback with [] keeps it stable (setUser is stable).
  const setSessionUser = useCallback((u: User | null) => {
    setUser(u);
    setIsAuthReady(true);
    if (u) persistIfDev(u);
  }, []);

  return (
    <AuthContext.Provider value={{ user, isAuthReady, isAuthenticated: !!user, isDevMode: devMode, login, logout, updateTier, updateProfile, setSessionUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};

export const DevModeIndicator = () => {
    const { user, isDevMode } = useAuth();
    if (!isDevMode || !user) return null;
    return (
        <div className="fixed bottom-4 right-4 z-[200] hidden items-center gap-2 rounded-lg border border-amber-500/40 bg-[#171714] px-3 py-2 text-xs font-bold text-amber-300 shadow-lg sm:flex">
            <span className="h-2 w-2 bg-amber-400" />
            Dev Mode
        </div>
    );
};
