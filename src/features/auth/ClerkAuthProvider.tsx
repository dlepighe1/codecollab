import React, { useEffect } from 'react';
import { isClerkConfigured, CLERK_PUBLISHABLE_KEY } from '../../lib/clerk';
import { ClerkProvider, useAuth as useClerkAuth } from '@clerk/clerk-react';
import { registerGetToken } from './tokenBridge';

const TokenBridge = () => {
    const { getToken } = useClerkAuth();
    useEffect(() => {
        registerGetToken(getToken);
        return () => registerGetToken(null);
    }, [getToken]);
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
