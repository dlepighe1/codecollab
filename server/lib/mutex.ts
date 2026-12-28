class Mutex {
    private tail: Promise<void> = Promise.resolve();

    async runExclusive<T>(task: () => Promise<T>): Promise<T> {
        let release!: () => void;
        const turn = new Promise<void>((resolve) => { release = resolve; });
        const previous = this.tail;
        this.tail = previous.then(() => turn);
        await previous;
        try {
            return await task();
        } finally {
            release();
        }
    }
}

export class KeyedMutex {
    private readonly locks = new Map<string, { mutex: Mutex; users: number }>();

    async runExclusive<T>(key: string, task: () => Promise<T>): Promise<T> {
        const entry = this.locks.get(key) ?? { mutex: new Mutex(), users: 0 };
        entry.users += 1;
        this.locks.set(key, entry);
        try {
            return await entry.mutex.runExclusive(task);
        } finally {
            entry.users -= 1;
            if (entry.users === 0) this.locks.delete(key);
        }
    }
}

// NOTE: room admission and file-tree writes used to hold module-level singletons of
// this mutex. Both moved to lib/locks.ts, which picks a Redis lock when Redis is the
// live store — a process-local mutex is not exclusion at all once a second instance
// is running. KeyedMutex is still the in-process fallback behind LocalLock.
