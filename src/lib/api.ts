import { getAuthToken } from '../features/auth/tokenBridge';
import { isDevMode, isClerkConfigured } from './clerk';

// Matches the convention used for the Socket.IO client (see stores/EventSocketContext.tsx) —
// there is no VITE_SERVER_URL in this project, VITE_SOCKET_URL points at the same Express+socket.io server.
const BASE = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';

export class ApiError extends Error {
    constructor(public status: number, path: string, public body?: { error?: string }) {
        super(`API ${path} failed: ${status}`);
    }
}

function getDevUserId(): string {
    try {
        const stored = localStorage.getItem('codecollab_auth');
        if (stored) {
            const user = JSON.parse(stored);
            if (user?.id && typeof user.id === 'string' && user.id.startsWith('dev-')) {
                return user.id;
            }
        }
    } catch {
        // ignore malformed storage, fall back below
    }
    return 'dev-local';
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Content-Type', 'application/json');
    if (isDevMode && !isClerkConfigured) {
        headers.set('X-Dev-User', getDevUserId());
        headers.set('X-Dev-Plan', localStorage.getItem('codecollab_dev_plan') || 'pro');
    } else {
        const token = await getAuthToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${BASE}${path}`, { ...init, headers });
    if (res.status === 204) return undefined as T;
    if (!res.ok) {
        let body: { error?: string } | undefined;
        try { body = await res.json(); } catch { /* non-JSON error body */ }
        throw new ApiError(res.status, path, body);
    }
    return res.json() as Promise<T>;
}
