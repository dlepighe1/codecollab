import { describe } from 'vitest';
import { InMemoryStore } from '../services/redis';
import { runStoreContract } from './storeContract';

describe('InMemoryStore', () => {
    runStoreContract(() => new InMemoryStore());
});
