import { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export interface Entitlements {
    execDailyLimit: number;
    aiDailyLimit: number;
    aiReview: boolean;
    aiCompletions: boolean;
    maxActiveRooms: number;
}

const FREE_FALLBACK: Entitlements = {
    execDailyLimit: 50,
    aiDailyLimit: 20,
    aiReview: true,
    aiCompletions: false,
    maxActiveRooms: 2,
};

let cache: Entitlements | null = null;
const listeners = new Set<(e: Entitlements) => void>();

// Dedupe concurrent refreshes so N listeners never trigger N fetches — every
// caller awaits (or ignores) the same in-flight request, and all listeners
// converge on the same resolved state.
let inflight: Promise<void> | null = null;
function refresh(): Promise<void> {
    inflight ??= apiFetch<{ entitlements: Entitlements }>('/api/profile')
        .then(({ entitlements }) => {
            cache = entitlements;
            listeners.forEach((l) => l(entitlements));
        })
        .catch(() => {
            listeners.forEach((l) => l(FREE_FALLBACK));
        })
        .finally(() => {
            inflight = null;
        });
    return inflight;
}

export function invalidateEntitlements() {
    cache = null;
    void refresh();
}

export function useEntitlements(): Entitlements {
    const [ent, setEnt] = useState<Entitlements>(cache ?? FREE_FALLBACK);
    useEffect(() => {
        listeners.add(setEnt);
        if (cache) setEnt(cache);
        else void refresh();
        return () => {
            listeners.delete(setEnt);
        };
    }, []);
    return ent;
}
