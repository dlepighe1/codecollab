import { describe, it, expect } from 'vitest';
import { resolveDevIdentity, parseHocuspocusDevToken } from '../auth';

describe('resolveDevIdentity', () => {
    it('returns identity for a dev- prefixed user when devMode is on', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-alice', name: 'Alice' } }, true);
        expect(id).toEqual({ userId: 'dev-alice', userName: 'Alice' });
    });

    it('returns null when devMode is off', () => {
        expect(resolveDevIdentity({ devUser: { id: 'dev-alice', name: 'Alice' } }, false)).toBeNull();
    });

    it('rejects ids without the dev- prefix', () => {
        expect(resolveDevIdentity({ devUser: { id: 'user_clerk123', name: 'Mallory' } }, true)).toBeNull();
    });

    it('returns null when no devUser provided', () => {
        expect(resolveDevIdentity({ token: 'something' }, true)).toBeNull();
    });
});

describe('parseHocuspocusDevToken', () => {
    it('extracts a dev- user id from a dev: token', () => {
        expect(parseHocuspocusDevToken('dev:dev-alice', true)).toBe('dev-alice');
    });
    it('returns null when devMode is off', () => {
        expect(parseHocuspocusDevToken('dev:dev-alice', false)).toBeNull();
    });
    it('returns null for malformed tokens', () => {
        expect(parseHocuspocusDevToken('dev:user_clerk123', true)).toBeNull();
        expect(parseHocuspocusDevToken('eyJhbGciOi...', true)).toBeNull();
    });
});
