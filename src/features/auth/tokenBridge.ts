// Bridges Clerk's hook-only getToken and signOut to code outside ClerkProvider's hooks.
type GetToken = () => Promise<string | null>;

let clerkGetToken: GetToken | null = null;

export const registerGetToken = (fn: GetToken | null) => { clerkGetToken = fn; };

let clerkSignOut: (() => Promise<unknown>) | null = null;

export const registerSignOut = (fn: (() => Promise<unknown>) | null) => { clerkSignOut = fn; };

/** Ends the Clerk session. Does nothing in development mode, which has none. */
export const signOutOfProvider = async (): Promise<void> => { await clerkSignOut?.(); };

export const getAuthToken = async (): Promise<string | null> =>
    clerkGetToken ? clerkGetToken() : null;
