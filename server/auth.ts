import { verifyToken } from '@clerk/backend';
import type { Socket } from 'socket.io';
import { logger } from './lib/logger';

export interface Identity {
    userId: string;
    userName: string;
}

export interface AuthInput {
    token?: string;
    devUser?: { id?: string; name?: string };
}

export const isDevMode = () => process.env.DEV_MODE === 'true';

// Pure: accepts a dev identity only in dev mode and only with the dev- prefix.
export function resolveDevIdentity(input: AuthInput, devMode: boolean): Identity | null {
    if (!devMode) return null;
    const devUser = input.devUser;
    if (devUser && typeof devUser.id === 'string' && devUser.id.startsWith('dev-')) {
        return { userId: devUser.id, userName: typeof devUser.name === 'string' ? devUser.name : 'Dev User' };
    }
    return null;
}

// Pure: Hocuspocus dev tokens look like "dev:dev-<id>".
export function parseHocuspocusDevToken(token: string | undefined, devMode: boolean): string | null {
    if (!devMode || !token || !token.startsWith('dev:')) return null;
    const userId = token.slice(4);
    return userId.startsWith('dev-') ? userId : null;
}

export async function verifyClerkToken(token: string): Promise<Identity> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) throw new Error('CLERK_SECRET_KEY is not configured');
    const claims = await verifyToken(token, { secretKey });
    return { userId: claims.sub, userName: (claims as Record<string, unknown>).name as string || '' };
}

export async function resolveIdentity(input: AuthInput): Promise<Identity> {
    const dev = resolveDevIdentity(input, isDevMode());
    if (dev) return dev;
    if (!input.token) throw new Error('missing auth token');
    return verifyClerkToken(input.token);
}

// Socket.IO middleware: rejects the connection unless identity resolves.
export async function authenticateSocket(socket: Socket, next: (err?: Error) => void) {
    try {
        const identity = await resolveIdentity((socket.handshake.auth ?? {}) as AuthInput);
        socket.data.userId = identity.userId;
        socket.data.userName = identity.userName;
        next();
    } catch (err) {
        logger.warn({ reason: (err as Error).message }, 'socket auth rejected');
        next(new Error('unauthorized'));
    }
}

// Hocuspocus token check: dev token or Clerk token → userId.
export async function resolveHocuspocusUser(token: string | undefined): Promise<string> {
    const devUserId = parseHocuspocusDevToken(token, isDevMode());
    if (devUserId) return devUserId;
    if (!token) throw new Error('missing token');
    const identity = await verifyClerkToken(token);
    return identity.userId;
}
