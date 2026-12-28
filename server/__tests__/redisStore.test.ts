import { describe, beforeAll, afterAll } from 'vitest';
import Redis from 'ioredis';
import { RedisStore } from '../services/redis';
import { runStoreContract } from './storeContract';

// Integration test: runs only when a real Redis is available.
//   REDIS_TEST_URL=redis://localhost:6379 npx vitest run server/__tests__/redisStore.test.ts
const URL = process.env.REDIS_TEST_URL;

describe.skipIf(!URL)('RedisStore (integration)', () => {
    const store = new RedisStore(URL!);
    const raw = new Redis(URL!);

    beforeAll(async () => { await store.connect(); });
    afterAll(async () => { await store.close(); raw.disconnect(); });

    runStoreContract(() => store, async () => { await raw.flushdb(); });
});
