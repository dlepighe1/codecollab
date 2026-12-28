import { describe, it, expect } from 'vitest';
import { snapshotRoomConfig, assignSlot, colorForSlot, parsePalette, roomIsFull, MAX_ROOM_MEMBERS } from '../rooms/config';
import { DEFAULT_SETTINGS } from '../services/profileRepo';

const defaultPalette = {
    hostColor: DEFAULT_SETTINGS.appearance.myCursorColor,
    participantColors: DEFAULT_SETTINGS.appearance.participantColors,
};

describe('snapshotRoomConfig', () => {
    it('captures palette and behavior flags from host settings', () => {
        const snap = snapshotRoomConfig(DEFAULT_SETTINGS);
        expect(JSON.parse(snap.palette)).toEqual({
            hostColor: DEFAULT_SETTINGS.appearance.myCursorColor,
            participantColors: DEFAULT_SETTINGS.appearance.participantColors,
        });
        expect(snap.notifyOnJoin).toBe('true');
        expect(snap.requireJoinApproval).toBe('false');
    });
});

describe('parsePalette', () => {
    it('falls back to the default palette when raw is undefined', () => {
        expect(parsePalette(undefined)).toEqual(defaultPalette);
    });
    it('falls back to the default palette when raw is not valid JSON', () => {
        expect(parsePalette('not json')).toEqual(defaultPalette);
    });
});

describe('assignSlot', () => {
    it('assigns 0 for the first participant', () => {
        expect(assignSlot({})).toBe(0);
    });
    it('assigns the lowest free index', () => {
        expect(assignSlot({ a: '0', b: '2' })).toBe(1);
    });
    it('appends when contiguous', () => {
        expect(assignSlot({ a: '0', b: '1' })).toBe(2);
    });
});

describe('roomIsFull', () => {
    it('caps a room at 4 people', () => {
        expect(MAX_ROOM_MEMBERS).toBe(4);
        expect(roomIsFull(3, false)).toBe(false); // 3 in, a 4th may join
        expect(roomIsFull(4, false)).toBe(true);  // full, a 5th is turned away
        expect(roomIsFull(5, false)).toBe(true);
    });
    it('always lets an existing member back in, even at capacity', () => {
        expect(roomIsFull(4, true)).toBe(false);
        expect(roomIsFull(10, true)).toBe(false);
    });
});

describe('colorForSlot', () => {
    const palette = { hostColor: '#3b82f6', participantColors: ['#ef4444', '#10b981'] };
    it('cycles when slots exceed palette length', () => {
        expect(colorForSlot(palette, 0)).toBe('#ef4444');
        expect(colorForSlot(palette, 1)).toBe('#10b981');
        expect(colorForSlot(palette, 2)).toBe('#ef4444'); // 2 % 2
    });
    it('falls back to a default palette when empty', () => {
        expect(colorForSlot({ hostColor: '#000000', participantColors: [] }, 0)).toMatch(/^#[0-9a-f]{6}$/i);
    });
});
