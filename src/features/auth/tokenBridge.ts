// Bridges Clerk's hook-only getToken to non-component code (socket setup).
type GetToken = () => Promise<string | null>;

let clerkGetToken: GetToken | null = null;

export const registerGetToken = (fn: GetToken | null) => { clerkGetToken = fn; };

export const getAuthToken = async (): Promise<string | null> =>
    clerkGetToken ? clerkGetToken() : null;
