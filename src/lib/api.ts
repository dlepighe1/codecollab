import { getAuthToken } from '../features/auth/tokenBridge';
import { isDevMode, isClerkConfigured } from './clerk';

// Matches the convention used for the Socket.IO client (see stores/EventSocketContext.tsx) —
// there is no VITE_SERVER_URL in this project, VITE_SOCKET_URL points at the same Express+socket.io server.
const BASE = import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001';

export class ApiError extends Error {
    constructor(public status: number, path: string, public body?: { error?: string }) {
        super(body?.error || `API ${path} failed: ${status}`);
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

async function authenticatedHeaders(initHeaders?: HeadersInit): Promise<Headers> {
    const headers = new Headers(initHeaders);
    headers.set('Content-Type', 'application/json');
    if (isDevMode && !isClerkConfigured) {
        headers.set('X-Dev-User', getDevUserId());
        headers.set('X-Dev-Plan', localStorage.getItem('codecollab_dev_plan') || 'pro');
    } else {
        const token = await getAuthToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
}

async function errorFromResponse(res: Response, path: string): Promise<ApiError> {
    let body: { error?: string } | undefined;
    try { body = await res.json(); } catch { /* non-JSON error body */ }
    return new ApiError(res.status, path, body);
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = await authenticatedHeaders(init.headers);
    const res = await fetch(`${BASE}${path}`, { ...init, headers });
    if (res.status === 204) return undefined as T;
    if (!res.ok) throw await errorFromResponse(res, path);
    return res.json() as Promise<T>;
}

export async function apiStream(
    path: string,
    body: unknown,
    onDelta: (delta: string) => void,
    signal?: AbortSignal,
): Promise<void> {
    const headers = await authenticatedHeaders();
    const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
    });
    if (!res.ok) throw await errorFromResponse(res, path);
    if (!res.body) throw new Error('The server returned an empty response.');

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let streamError: string | null = null;

    while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const event of events) {
            const data = event.split('\n').find((line) => line.startsWith('data: '))?.slice(6);
            if (!data || data === '[DONE]') continue;
            try {
                const payload = JSON.parse(data) as { delta?: string; error?: string };
                if (payload.delta) onDelta(payload.delta);
                if (payload.error) streamError = payload.error;
            } catch {
                streamError = 'The AI response could not be read.';
            }
        }
        if (done) break;
    }

    if (streamError) throw new Error(streamError.replace(/\s+[—–]\s+/g, ' - '));
}
