import { useEffect, useState } from 'react';

type Dependency = { ok: boolean; detail?: string };
export interface Readiness {
    ok: boolean;
    dependencies: Record<string, Dependency>;
    capabilities?: { ai: string; profiles: string; execution: string };
}

export function useReadiness() {
    const [status, setStatus] = useState<Readiness | null>(null);
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        let stopped = false;
        let timer: ReturnType<typeof setTimeout>;
        let controller: AbortController;
        const poll = async () => {
            controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 7000);
            try {
                const response = await fetch(`${import.meta.env.VITE_SOCKET_URL || 'http://localhost:3001'}/ready`, { signal: controller.signal, cache: 'no-store' });
                const value = await response.json() as Readiness;
                if (!value.dependencies) throw new Error('Invalid readiness response');
                if (!stopped) setStatus(value);
            } catch {
                if (!stopped) setStatus({ ok: false, dependencies: {} });
            } finally {
                clearTimeout(timeout);
                if (!stopped) timer = setTimeout(poll, 15000);
            }
        };
        void poll();
        return () => { stopped = true; clearTimeout(timer); controller?.abort(); };
    }, [retry]);
    const executionDisabled = status?.capabilities?.execution === 'disabled';
    const available = !executionDisabled && !!status?.ok && !!status.dependencies.executor?.ok && !!status.dependencies.execWorkers?.ok && !!status.dependencies.store?.ok;
    const message = !status ? 'Checking execution service…'
        : executionDisabled ? 'Showcase: shared editing is available. Code execution and challenge judging are disabled on this deployment.'
        : status.dependencies.persistence?.ok === false ? 'Room saving is interrupted. Keep this page open and copy important code. The server is retrying storage automatically.'
        : available ? (status.capabilities?.execution === 'mock' ? 'Demo executor: runs are simulated.' : 'Execution service available.')
        : import.meta.env.VITE_DEV_MODE === 'true' ? 'Execution unavailable. Start Docker and run npm run stack:up, then install the language runtimes. Readiness is checked again automatically.' : 'Execution is temporarily unavailable. Your editor is still open; runs will return when the service recovers.';
    return { status, available, message, refresh: () => setRetry(n => n + 1) };
}
