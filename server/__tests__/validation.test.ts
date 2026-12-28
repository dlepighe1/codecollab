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

    it('rejects room ids that could escape the Redis key namespace', () => {
        expect(schemas['join-room'].safeParse({ roomId: 'room:other' }).success).toBe(false);
        expect(schemas['join-room'].safeParse({ roomId: '../room' }).success).toBe(false);
    });

    it('accepts all six configured languages and rejects unknown runtimes', () => {
        for (const language of ['javascript', 'typescript', 'python', 'java', 'cpp', 'go']) {
            expect(schemas['join-room'].safeParse({ roomId: 'room-1', config: { language } }).success).toBe(true);
        }
        expect(schemas['join-room'].safeParse({ roomId: 'room-1', config: { language: 'ruby' } }).success).toBe(false);
    });

    it('rejects execute-code missing fileId', () => {
        expect(schemas['execute-code'].safeParse({ roomId: 'r1' }).success).toBe(false);
    });

    it('rejects execute-code with a non-string fileId', () => {
        expect(schemas['execute-code'].safeParse({ roomId: 'r1', fileId: 123 }).success).toBe(false);
    });

    it('accepts a valid execute-code payload', () => {
        expect(schemas['execute-code'].safeParse({ roomId: 'r1', fileId: 'main' }).success).toBe(true);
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

describe('join-room payload compatibility with the client', () => {
    // Regression: withValidation drops the WHOLE event when a schema misses, so a
    // room type the client can navigate to but the schema rejected did not degrade
    // gracefully — it made that room type impossible to join at all.
    it.each(['Playground', 'Collab', 'Interview', 'Challenge'])('accepts the %s room type', (type) => {
        const result = schemas['join-room'].safeParse({ roomId: 'room-1', config: { type } });
        expect(result.success).toBe(true);
    });

    it('rejects a room type the client cannot produce', () => {
        expect(schemas['join-room'].safeParse({ roomId: 'room-1', config: { type: 'Whiteboard' } }).success).toBe(false);
    });

    it('keeps the avatar so participants render as faces rather than initials', () => {
        const result = schemas['join-room'].safeParse({
            roomId: 'room-1',
            user: { name: 'Alice', avatar: 'https://img.clerk.com/abc.png' },
        });
        expect(result.success).toBe(true);
        expect(result.success && result.data.user?.avatar).toBe('https://img.clerk.com/abc.png');
    });

    it('accepts the empty avatar dev identities carry', () => {
        expect(schemas['join-room'].safeParse({ roomId: 'room-1', user: { name: 'Dev', avatar: '' } }).success).toBe(true);
    });

    it('refuses a non-https avatar, which every other participant would load as an <img src>', () => {
        for (const avatar of ['http://tracker.example/pixel.png', 'javascript:alert(1)', 'not-a-url']) {
            expect(schemas['join-room'].safeParse({ roomId: 'room-1', user: { name: 'Mallory', avatar } }).success).toBe(false);
        }
    });

    it('still strips identity fields the client sends but the server must not trust', () => {
        const result = schemas['join-room'].safeParse({
            roomId: 'room-1',
            user: { id: 'someone-else', plan: 'pro', name: 'Alice' },
        });
        expect(result.success).toBe(true);
        expect(result.success && result.data.user).toEqual({ name: 'Alice' });
    });
});
