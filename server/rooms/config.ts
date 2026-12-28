import type { Settings } from '../services/profileRepo';
import { DEFAULT_SETTINGS } from '../services/profileRepo';
import { LANGUAGE_TEMPLATES, templateKeyFor } from '../templates';
import type { ExecResult } from '../services/executor';

export interface Palette { hostColor: string; participantColors: string[]; }

// A room holds at most this many people, counting the host (host + 3 others).
export const MAX_ROOM_MEMBERS = 4;

// How long someone who disconnected or left keeps their seat before a newcomer may have it.
export const ABSENT_SEAT_MS = 60_000;

// Files plus folders. The whole tree is stored and rewritten as one value.
export const MAX_ROOM_NODES = 500;

// Whether a would-be joiner should be turned away. Existing members (rejoin/
// reconnect) are always let back in — the cap only blocks NEW people once the
// room is at capacity. The host is an existing member by the time anyone else
// joins, so callers only need to pass whether THIS user is already a member.
export function roomIsFull(memberCount: number, alreadyMember: boolean): boolean {
    return !alreadyMember && memberCount >= MAX_ROOM_MEMBERS;
}

// Typed execute-code ack: `kind` distinguishes success/compile/runtime failures
// from the various "we didn't even try to run it" denial reasons.
export type ExecAck = ExecResult & {
    kind: 'success' | 'compile-error' | 'runtime-error' | 'not-runnable' | 'forbidden' | 'rate-limited' | 'quota' | 'busy' | 'executor-down';
};

// Spec §3 rule: the console only runs files whose extension matches the room language.
export function runnableFile(fileName: string, roomLanguage: string): boolean {
    const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
    if (!ext) return false;
    return LANGUAGE_TEMPLATES[templateKeyFor(roomLanguage)].ext === ext;
}

// Snapshot host settings into room-config hash fields (Redis hashes store strings).
// Behavior is fixed for the room's lifetime even if the host edits settings later (spec §3).
export function snapshotRoomConfig(settings: Settings): { palette: string; notifyOnJoin: string; requireJoinApproval: string } {
    return {
        palette: JSON.stringify({
            hostColor: settings.appearance.myCursorColor,
            participantColors: settings.appearance.participantColors,
        }),
        notifyOnJoin: String(settings.notifications.notifyOnJoin),
        requireJoinApproval: String(settings.privacy.requireJoinApproval),
    };
}

export function parsePalette(raw: string | undefined): Palette {
    try {
        const p = raw ? JSON.parse(raw) : null;
        if (p && typeof p.hostColor === 'string' && Array.isArray(p.participantColors)) return p;
    } catch { /* fall through */ }
    return {
        hostColor: DEFAULT_SETTINGS.appearance.myCursorColor,
        participantColors: DEFAULT_SETTINGS.appearance.participantColors,
    };
}

// Lowest free slot index given existing assignments (hash values are stringified ints).
export function assignSlot(existing: Record<string, string>): number {
    const taken = new Set(Object.values(existing).map(Number));
    let i = 0;
    while (taken.has(i)) i++;
    return i;
}

export function colorForSlot(palette: Palette, slot: number): string {
    const colors = palette.participantColors.length > 0
        ? palette.participantColors
        : DEFAULT_SETTINGS.appearance.participantColors;
    return colors[slot % colors.length];
}
