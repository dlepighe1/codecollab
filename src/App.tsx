
import React, { lazy, Suspense } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth, DevModeIndicator } from './features/auth/AuthContext';
import { ClerkAuthProvider, ClerkUserSync } from './features/auth/ClerkAuthProvider';
import { isClerkConfigured } from './lib/clerk';
import { SocketProvider } from './stores/EventSocketContext';

const LandingPage = lazy(() => import('./features/landing/LandingPage').then(m => ({ default: m.LandingPage })));
const Dashboard = lazy(() => import('./features/dashboard/Dashboard').then(m => ({ default: m.Dashboard })));
const ChallengesPage = lazy(() => import('./features/challenges/ChallengesPage').then(m => ({ default: m.ChallengesPage })));
const ChallengeWorkbench = lazy(() => import('./features/challenges/ChallengeWorkbench').then(m => ({ default: m.ChallengeWorkbench })));
const AccountPage = lazy(() => import('./features/account/AccountPage').then(m => ({ default: m.AccountPage })));
const RoomPage = lazy(() => import('./pages/Room').then(m => ({ default: m.RoomPage })));

const ProtectedRoute = ({ children }: { children?: React.ReactNode }) => {
    const { isAuthenticated } = useAuth();
    if (!isAuthenticated) return <Navigate to="/" />;
    return <>{children}</>;
};

const AppRoutes = () => {
    const { isAuthenticated, isAuthReady } = useAuth();
    // Preserve protected deep links while Clerk and the profile hydrate.
    if (!isAuthReady) return <main className="grid min-h-screen place-items-center" role="status">Loading your session…</main>;

    return (
        <Suspense fallback={<div className="grid min-h-[100dvh] w-full place-items-center bg-[#edf1f7] text-sm text-[#52617d]"><span className="animate-pulse font-semibold">Loading CodeCollab...</span></div>}>
            <Routes>
                <Route path="/" element={isAuthenticated ? <Navigate to="/dashboard" /> : <LandingPage />} />
                <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                <Route path="/challenges" element={<ProtectedRoute><ChallengesPage /></ProtectedRoute>} />
                <Route path="/challenges/:id" element={<ProtectedRoute><ChallengeWorkbench /></ProtectedRoute>} />
                <Route path="/account" element={<ProtectedRoute><AccountPage /></ProtectedRoute>} />
                {/* Route with optional roomId, though RoomPage will handle redirect if missing */}
                <Route path="/room/:type/:roomId" element={<ProtectedRoute><RoomPage /></ProtectedRoute>} />
                <Route path="/room/:type" element={<ProtectedRoute><RoomPage /></ProtectedRoute>} />
                <Route path="*" element={<Navigate to="/" />} />
            </Routes>
        </Suspense>
    );
};

export default function App() {
    return (
        <ClerkAuthProvider>
            <AuthProvider>
                {/* Descendant of both ClerkProvider (above) and AuthProvider — the one place
                    both useUser() and useAuth() are available to hydrate the session. */}
                {isClerkConfigured && <ClerkUserSync />}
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
