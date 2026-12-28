import { describe, it, expect, afterEach, vi } from 'vitest';
import { resolveDevIdentity, parseHocuspocusDevToken, resolveIdentity, setPlanResolver } from '../auth';

vi.mock('@clerk/backend', () => ({
    verifyToken: vi.fn(async () => ({ sub: 'user_clerk1', name: 'Clerky' })),
}));

describe('resolveDevIdentity', () => {
    it('returns identity for a dev- prefixed user when devMode is on', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-alice', name: 'Alice' } }, true);
        expect(id).toEqual({ userId: 'dev-alice', userName: 'Alice', plan: 'pro' });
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

describe('dev identity plan', () => {
    it('accepts declared plan in dev mode', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a', name: 'A', plan: 'free' } }, true);
        expect(id?.plan).toBe('free');
    });
    it('defaults dev plan to pro', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a' } }, true);
        expect(id?.plan).toBe('pro');
    });
    it('rejects invalid plan strings to default', () => {
        const id = resolveDevIdentity({ devUser: { id: 'dev-a', plan: 'enterprise' as never } }, true);
        expect(id?.plan).toBe('pro');
    });
});

describe('plan resolver (Clerk path)', () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; setPlanResolver(async () => 'free'); });

    it('does not consult the resolver for dev identities', async () => {
        setPlanResolver(async () => { throw new Error('resolver must not be called for dev ids'); });
        process.env.DEV_MODE = 'true';
        const id = await resolveIdentity({ devUser: { id: 'dev-b', name: 'B' } });
        expect(id.plan).toBe('pro');
    });

    it('attaches plan from the registered resolver on the Clerk path', async () => {
        delete process.env.DEV_MODE;
        process.env.CLERK_SECRET_KEY = 'sk_test_fake';
        setPlanResolver(async () => 'pro');
        const id = await resolveIdentity({ token: 'any-token' });
        expect(id).toEqual({ userId: 'user_clerk1', userName: 'Clerky', plan: 'pro' });
    });

    it('degrades to free when the resolver throws on the Clerk path', async () => {
        delete process.env.DEV_MODE;
        process.env.CLERK_SECRET_KEY = 'sk_test_fake';
        setPlanResolver(async () => { throw new Error('supabase blip'); });
        const id = await resolveIdentity({ token: 'any-token' });
        expect(id).toEqual({ userId: 'user_clerk1', userName: 'Clerky', plan: 'free' });
    });
});
