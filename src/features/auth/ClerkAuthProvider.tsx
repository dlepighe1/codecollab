import React, { useEffect } from 'react';
import { isClerkConfigured, CLERK_PUBLISHABLE_KEY } from '../../lib/clerk';
import { ClerkProvider, useAuth as useClerkAuth, useUser } from '@clerk/clerk-react';
import { registerGetToken, registerSignOut } from './tokenBridge';
import { useAuth } from './hooks/useAuth';
import { apiFetch } from '../../lib/api';
import type { User } from '../../types';
import { normalizeAppTheme } from '../../lib/appTheme';

const TokenBridge = () => {
    const { getToken, signOut } = useClerkAuth();
    useEffect(() => {
        registerGetToken(getToken);
        return () => registerGetToken(null);
    }, [getToken]);
    useEffect(() => {
        registerSignOut(() => signOut());
        return () => registerSignOut(null);
    }, [signOut]);
    return null;
};

// Mirrors the Clerk session into AuthContext (ledger 3). App-wide UI (Dashboard,
// Settings, workspace) reads `user` from AuthContext regardless of auth backend,
// so once Clerk resolves a session we hydrate AuthContext from it — fetching
// plan + displayName from OUR profile store (not Clerk metadata), and leaving
// usage/billing undefined so the dashboard's own /api/usage fetch is the source
// of truth for those (never fabricate metrics here).
//
// NOT mounted by ClerkAuthProvider itself: ClerkAuthProvider sits OUTSIDE
// AuthProvider in the provider tree (see App.tsx), so a component rendered
// directly here (like TokenBridge) has Clerk context but no Auth context.
// ClerkUserSync is exported and mounted from App.tsx instead, where it's a
// descendant of both ClerkProvider and AuthProvider.
export const ClerkUserSync = () => {
    const { user: clerkUser, isLoaded } = useUser();
    const { setSessionUser } = useAuth();

    useEffect(() => {
        if (!isLoaded) return;
        if (!clerkUser) { setSessionUser(null); return; }
        let cancelled = false;
        (async () => {
            let plan: string = 'free';
            let displayName = clerkUser.fullName || clerkUser.username || 'User';
            let avatar = clerkUser.imageUrl;
            let dashboardTheme = normalizeAppTheme(undefined);
            try {
                const { profile } = await apiFetch<{ profile: { plan: string; displayName: string; avatar?: string } }>('/api/profile', { signal: AbortSignal.timeout(8000) });
                plan = profile.plan;
                if (profile.displayName) displayName = profile.displayName;
                if (profile.avatar) avatar = profile.avatar;
            } catch {
                // Offline / profile store unreachable: fall back to Clerk fields + free tier.
            }
            try {
                const settings = await apiFetch<{ appearance?: { appTheme?: string } }>('/api/settings', { signal: AbortSignal.timeout(8000) });
                dashboardTheme = normalizeAppTheme(settings.appearance?.appTheme);
            } catch {
                // Theme settings are optional at hydration time; the signed-in shell has a safe light default.
            }
            if (cancelled) return;
            setSessionUser({
                id: clerkUser.id,
                name: displayName,
                username: clerkUser.username || clerkUser.id,
                email: clerkUser.primaryEmailAddress?.emailAddress || '',
                avatar,
                tier: plan === 'pro' ? 'Pro' : 'Free',
                dashboardTheme,
            } as User);
        })();
        return () => { cancelled = true; };
    }, [isLoaded, clerkUser, setSessionUser]);

    return null;
};

export const ClerkAuthProvider = ({ children }: { children: React.ReactNode }) => {
    if (!isClerkConfigured) {
        return <>{children}</>;
    }

    return (
        <ClerkProvider publishableKey={CLERK_PUBLISHABLE_KEY}>
            <TokenBridge />
            {children}
        </ClerkProvider>
    );
};
