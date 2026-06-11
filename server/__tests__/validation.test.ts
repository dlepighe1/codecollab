import { describe, it, expect, vi } from 'vitest';
import { schemas, withValidation } from '../validation';

describe('schemas', () => {
    it('accepts a valid join-room payload', () => {
        const result = schemas['join-room'].safeParse({
            roomId: 'room-1',
            user: { id: 'ignored', name: 'Alice' },
            config: { language: 'python', name: 'My Room', type: 'Collab' },
        });
        expect(result.success).toBe(true);
    });

    it('rejects join-room without roomId', () => {
        expect(schemas['join-room'].safeParse({ user: {} }).success).toBe(false);
    });

    it('rejects execute-code with a non-string code', () => {
        expect(schemas['execute-code'].safeParse({ roomId: 'r', language: 'python', code: 42 }).success).toBe(false);
    });

    it('rejects oversized code payloads', () => {
        const big = 'x'.repeat(200_001);
        expect(schemas['execute-code'].safeParse({ roomId: 'r', language: 'python', code: big }).success).toBe(false);
    });

    it('accepts file:move with null targetFolderId', () => {
        expect(schemas['file:move'].safeParse({ roomId: 'r', fileId: 'f1', targetFolderId: null }).success).toBe(true);
    });
});

describe('withValidation', () => {
    it('invokes the handler with parsed data', () => {
        const handler = vi.fn();
        const wrapped = withValidation('check-room', schemas['check-room'], handler);
        wrapped({ roomId: 'abc' }, () => {});
        expect(handler).toHaveBeenCalledWith({ roomId: 'abc' }, expect.any(Function));
    });

    it('drops invalid payloads without calling the handler', () => {
        const handler = vi.fn();
        const wrapped = withValidation('check-room', schemas['check-room'], handler);
        wrapped({ roomId: 123 }, undefined);
        expect(handler).not.toHaveBeenCalled();
    });
});
