import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { restoreOrSeedDoc, encodeDoc } from '../collab';

describe('restoreOrSeedDoc', () => {
    it('seeds the main file template when no stored state exists', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'python');
        expect(doc.getText('file:main').toString()).toBe('print("Hello CodeCollab!")');
    });

    it('restores a stored doc instead of seeding', () => {
        const original = new Y.Doc();
        original.getText('file:main').insert(0, 'my edited code');
        const stored = encodeDoc(original);

        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, stored, 'python');
        expect(doc.getText('file:main').toString()).toBe('my edited code');
    });

    it('falls back to javascript for unknown languages', () => {
        const doc = new Y.Doc();
        restoreOrSeedDoc(doc, null, 'brainfuck');
        expect(doc.getText('file:main').toString()).toContain('console.log');
    });
});
