import { describe, expect, it } from 'vitest';
import { KeyedMutex } from '../lib/mutex';

describe('KeyedMutex', () => {
    it('serializes work for one key without blocking another key', async () => {
        const mutex = new KeyedMutex();
        const events: string[] = [];
        let releaseFirst!: () => void;
        const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

        const first = mutex.runExclusive('room-a', async () => {
            events.push('a1-start');
            await firstGate;
            events.push('a1-end');
        });
        const second = mutex.runExclusive('room-a', async () => { events.push('a2'); });
        const other = mutex.runExclusive('room-b', async () => { events.push('b1'); });

        await other;
        expect(events).toEqual(['a1-start', 'b1']);
        releaseFirst();
        await Promise.all([first, second]);
        expect(events).toEqual(['a1-start', 'b1', 'a1-end', 'a2']);
    });
});
