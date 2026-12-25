import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SignedIn, SignedOut, SignIn } from '@clerk/clerk-react';
import { ClerkAuthProvider } from '../../src/features/auth/ClerkAuthProvider';
import { isClerkConfigured, isDevMode } from '../../src/lib/clerk';
import { App } from './App';
import './admin.css';

const Gate = () => {
    if (isClerkConfigured) return <><SignedIn><App /></SignedIn><SignedOut><main className="center"><h1>CodeCollab Admin</h1><SignIn routing="virtual" withSignUp={false} /></main></SignedOut></>;
    if (isDevMode) return <App />;
    return <main className="center"><h1>CodeCollab Admin</h1><p>Sign-in is not set up. Set VITE_CLERK_PUBLISHABLE_KEY and rebuild.</p></main>;
};

createRoot(document.getElementById('root')!).render(<StrictMode><ClerkAuthProvider><Gate /></ClerkAuthProvider></StrictMode>);
