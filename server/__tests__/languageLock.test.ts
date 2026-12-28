import { describe, it, expect } from 'vitest';
import { runnableFile } from '../rooms/config';

describe('runnableFile', () => {
    it('accepts a file whose extension matches the room language', () => {
        expect(runnableFile('main.py', 'python')).toBe(true);
        expect(runnableFile('main.cpp', 'c++')).toBe(true);   // alias normalization
        expect(runnableFile('main.ts', 'typescript')).toBe(true);
    });
    it('rejects extension mismatches and non-files', () => {
        expect(runnableFile('main.py', 'javascript')).toBe(false);
        expect(runnableFile('README', 'python')).toBe(false);
        expect(runnableFile('notes.md', 'python')).toBe(false);
    });
});
