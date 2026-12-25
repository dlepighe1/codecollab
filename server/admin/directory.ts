// Sign-in accounts (email, last sign-in) live in Clerk, not in our profile store.
import { createClerkClient } from '@clerk/backend';

export interface Account { email: string; lastSignInAt: number | null; }
export interface Directory {
    /** Ids of accounts matching an email, name or id. */
    search(query: string): Promise<string[]>;
    lookup(userIds: string[]): Promise<Map<string, Account>>;
    /** Deletes the sign-in account. Already gone counts as success. */
    remove(userId: string): Promise<void>;
}

/** null in development mode, which has no sign-in accounts. */
export function createDirectory(secretKey = process.env.CLERK_SECRET_KEY): Directory | null {
    if (!secretKey) return null;
    const { users } = createClerkClient({ secretKey });
    return {
        search: async (query) => (await users.getUserList({ query, limit: 50 })).data.map((user) => user.id),
        lookup: async (userIds) => {
            // An empty filter would return everyone.
            if (userIds.length === 0) return new Map();
            const { data } = await users.getUserList({ userId: userIds, limit: 100 });
            return new Map(data.map((user) => [user.id, { email: user.primaryEmailAddress?.emailAddress ?? '', lastSignInAt: user.lastSignInAt }]));
        },
        remove: async (userId) => {
            try { await users.deleteUser(userId); }
            catch (err) { if ((err as { status?: number }).status !== 404) throw err; }
        },
    };
}
