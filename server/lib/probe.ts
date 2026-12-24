// Share in-flight probes and cache both success and failure: polling clients
// cannot turn readiness into an upstream request amplifier.
export function cachedProbe<T>(probe: () => Promise<T>, ttlMs = 10000) {
    let cached: { at: number; value: T } | undefined;
    let pending: Promise<T> | undefined;
    return () => {
        if (cached && Date.now() - cached.at < ttlMs) return Promise.resolve(cached.value);
        if (!pending) pending = probe().then(value => { cached = { at: Date.now(), value }; return value; }).finally(() => { pending = undefined; });
        return pending;
    };
}
