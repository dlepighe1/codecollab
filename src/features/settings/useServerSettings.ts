import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, ApiError } from '../../lib/api';
import type { DashboardTheme } from '../../types';
import { normalizeAppTheme } from '../../lib/appTheme';

// Mirrors server/services/profileRepo.ts Settings + DEFAULT_SETTINGS —
// keep in sync if the server shape changes.
export interface ServerSettings {
    appearance: {
        appTheme: DashboardTheme;
        editorTheme: string;
        myCursorColor: string;
        participantColors: string[];
    };
    notifications: {
        notifyOnJoin: boolean;
    };
    privacy: {
        requireJoinApproval: boolean;
    };
}

export const DEFAULT_SERVER_SETTINGS: ServerSettings = {
    appearance: {
        appTheme: 'Light',
        editorTheme: 'Default',
        myCursorColor: '#3b82f6',
        participantColors: ['#ef4444', '#10b981', '#f59e0b', '#a855f7', '#06b6d4', '#f97316'],
    },
    notifications: { notifyOnJoin: true },
    privacy: { requireJoinApproval: false },
};

interface UseServerSettingsResult {
    settings: ServerSettings;
    loading: boolean;
    /** PUTs the next settings to the server. Returns true on success, false on failure (state is reverted). */
    save: (next: ServerSettings) => Promise<boolean>;
}

export function useServerSettings(): UseServerSettingsResult {
    const [settings, setSettings] = useState<ServerSettings>(DEFAULT_SERVER_SETTINGS);
    const [loading, setLoading] = useState(true);
    // Last value we know the server actually holds (or the documented default
    // before the first successful fetch) — what a failed GET falls back to.
    const lastGood = useRef<ServerSettings>(DEFAULT_SERVER_SETTINGS);
    // Guard: only true after a successful GET. While false, save() refuses to
    // PUT — otherwise a failed mount fetch would leave `settings` at the
    // defaults and a later save() would clobber the user's real server
    // settings with that defaults object.
    const loadedFromServer = useRef(false);
    // Guard against overlapping saves (e.g. rapid toggles firing two PUTs).
    // Only the LATEST in-flight save is allowed to revert on failure — an
    // older save's failure must not clobber a newer save's optimistic state.
    const saveSeq = useRef(0);

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const raw = await apiFetch<ServerSettings>('/api/settings');
                const data = { ...raw, appearance: { ...raw.appearance, appTheme: normalizeAppTheme(raw.appearance.appTheme) } };
                if (cancelled) return;
                lastGood.current = data;
                loadedFromServer.current = true;
                setSettings(data);
            } catch {
                // ApiError (or network failure): fall back to the last known-good
                // local state / documented defaults — never leave the UI blank.
                if (!cancelled) setSettings(lastGood.current);
            } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const save = useCallback(async (next: ServerSettings): Promise<boolean> => {
        if (!loadedFromServer.current) {
            // The mount GET failed, so `next` was built on top of defaults, not
            // the user's real server state. Retry the GET once to repair local
            // state, but refuse this save either way — the caller's edit was
            // based on stale data and must be redone against the real settings.
            try {
                const raw = await apiFetch<ServerSettings>('/api/settings');
                const data = { ...raw, appearance: { ...raw.appearance, appTheme: normalizeAppTheme(raw.appearance.appTheme) } };
                lastGood.current = data;
                loadedFromServer.current = true;
                setSettings(data);
            } catch {
                // Still unreachable — nothing to repair.
            }
            return false;
        }
        const mySeq = ++saveSeq.current;
        setSettings(next); // optimistic
        try {
            await apiFetch<void>('/api/settings', {
                method: 'PUT',
                body: JSON.stringify(next),
            });
            lastGood.current = next;
            return true;
        } catch (err) {
            // Only revert if no newer save has started since — an older
            // failed save must not stomp a newer save's optimistic state.
            // Revert to the last known-good server value, not a stale
            // pre-save snapshot (which could itself be an unsaved edit).
            if (mySeq === saveSeq.current) setSettings(lastGood.current);
            if (!(err instanceof ApiError)) {
                console.warn('[Settings] save failed', err);
            }
            return false;
        }
    }, []);

    return { settings, loading, save };
}
