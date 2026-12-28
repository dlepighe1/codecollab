import { verifyToken } from '@clerk/backend';
import type { Socket } from 'socket.io';
import type { Request, Response, NextFunction } from 'express';
import { logger } from './lib/logger';
import { type Plan, defaultPlan, isPlan } from './lib/entitlements';

declare module 'socket.io' {
    interface SocketData {
        userId: string;
        userName: string;
        plan: Plan;
        connectedAt: number;
    }
}

export interface Identity {
    userId: string;
    userName: string;
    plan: Plan;
}

export interface AuthInput {
    token?: string;
    devUser?: { id?: string; name?: string; plan?: Plan };
}

// Express Request enriched by authenticateRequest; profile routes import this.
export type AuthedRequest = Request & { userId?: string; plan?: Plan; userName?: string };

export const isDevMode = () => process.env.DEV_MODE === 'true';

// Clerk users get their plan from the profile repo; wired in index.ts at startup.
let planResolver: (userId: string) => Promise<Plan> = async () => defaultPlan();
export const setPlanResolver = (fn: typeof planResolver) => { planResolver = fn; };

// Pure: accepts a dev identity only in dev mode and only with the dev- prefix.
// Dev identities default to the 'pro' plan so devs can exercise every feature.
export function resolveDevIdentity(input: AuthInput, devMode: boolean): Identity | null {
    if (!devMode) return null;
    const devUser = input.devUser;
    if (devUser && typeof devUser.id === 'string' && devUser.id.startsWith('dev-')) {
        return {
            userId: devUser.id,
            userName: typeof devUser.name === 'string' ? devUser.name : 'Dev User',
            plan: isPlan(devUser.plan) ? devUser.plan : 'pro',
        };
    }
    return null;
}

// Pure: Hocuspocus dev tokens look like "dev:dev-<id>".
export function parseHocuspocusDevToken(token: string | undefined, devMode: boolean): string | null {
    if (!devMode || !token || !token.startsWith('dev:')) return null;
    const userId = token.slice(4);
    return userId.startsWith('dev-') ? userId : null;
}

export async function verifyClerkToken(token: string): Promise<Omit<Identity, 'plan'>> {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) throw new Error('CLERK_SECRET_KEY is not configured');
    const claims = await verifyToken(token, { secretKey });
    return { userId: claims.sub, userName: (claims as Record<string, unknown>).name as string || '' };
}

export async function resolveIdentity(input: AuthInput): Promise<Identity> {
    const dev = resolveDevIdentity(input, isDevMode());
    if (dev) return dev;
    if (!input.token) throw new Error('missing auth token');
    const base = await verifyClerkToken(input.token);
    const plan = await planResolver(base.userId).catch((err) => {
        logger.warn({ err, userId: base.userId }, 'plan resolution failed, using configured default');
        return defaultPlan();
    });
    return { ...base, plan };
}

// Socket.IO middleware: rejects the connection unless identity resolves.
// Note: plan is fixed at handshake; the dev plan switcher affects sockets only after reconnect.
export async function authenticateSocket(socket: Socket, next: (err?: Error) => void) {
    try {
        const identity = await resolveIdentity((socket.handshake.auth ?? {}) as AuthInput);
        socket.data.userId = identity.userId;
        socket.data.userName = identity.userName;
        socket.data.plan = identity.plan;
        socket.data.connectedAt = Date.now();
        next();
    } catch (err) {
        logger.warn({ reason: (err as Error).message }, 'socket auth rejected');
        next(new Error('unauthorized'));
    }
}

// Express middleware: Bearer Clerk token, or X-Dev-User header in dev mode.
export async function authenticateRequest(req: Request, res: Response, next: NextFunction) {
    try {
        const devHeader = req.header('X-Dev-User');
        const bearer = req.header('Authorization')?.replace(/^Bearer\s+/i, '');
        const identity = await resolveIdentity({
            token: bearer,
            devUser: devHeader ? { id: devHeader, plan: req.header('X-Dev-Plan') as Plan | undefined } : undefined,
        });
        (req as AuthedRequest).userId = identity.userId;
        (req as AuthedRequest).plan = identity.plan;
        (req as AuthedRequest).userName = identity.userName;
        next();
    } catch (err) {
        logger.warn({ reason: (err as Error).message }, 'http auth rejected');
        res.status(401).json({ error: 'unauthorized' });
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
