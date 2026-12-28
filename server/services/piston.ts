import { logger } from '../lib/logger';
import type { CodeExecutor, ExecRequest, ExecResult } from './executor';

// Piston runtimes, keyed by the language names the client sends. Versions are
// pinned to runtimes available on the public emkc instance; a self-hosted
// Piston can install matching versions (see docker/piston/).
export interface PistonRuntime { language: string; version: string; }

const RUNTIMES: Record<string, PistonRuntime> = {
    'javascript': { language: 'javascript', version: '20.11.1' },
    'typescript': { language: 'typescript', version: '5.0.3' },
    'python': { language: 'python', version: '3.12.0' },
    'java': { language: 'java', version: '15.0.2' },
    'c++': { language: 'c++', version: '10.2.0' },
    'cpp': { language: 'c++', version: '10.2.0' },
    'go': { language: 'go', version: '1.16.2' },
};

export const runtimeFor = (language: string): PistonRuntime | null =>
    RUNTIMES[language] ?? null;

interface PistonStage {
    stdout: string;
    stderr: string;
    code: number | null;
    signal?: string | null;
    status?: string | null; // why Piston stopped it, see STOPPED
    output: string;
}

interface PistonResponse {
    run: PistonStage;
    compile?: PistonStage;
}

const STOPPED: Record<string, string> = {
    TO: 'Time limit exceeded. The program was stopped.',
    OL: 'Output limit exceeded. The program printed too much and was stopped.',
    EL: 'Output limit exceeded. The program printed too many errors and was stopped.',
};

export function normalizePistonResponse(res: PistonResponse): ExecResult {
    // A failed compile stage means the program never ran — surface it directly.
    const compile = res.compile;
    if (compile && compile.code !== 0 && compile.code !== null) {
        const stderr = compile.stderr || compile.output || 'Compilation failed';
        return { stdout: '', stderr, exitCode: compile.code, phase: 'compile' };
    }

    const run = res.run;
    const stdout = run?.stdout ?? '';
    let stderr = run?.stderr ?? '';
    const exitCode = run?.code ?? 1;
    // No exit code but a signal == killed (e.g. timeout/OOM). Make it legible.
    const stopped = STOPPED[run?.status ?? ''];
    if (run?.code == null && stopped) {
        // When Piston aborts its own sandbox, the sandbox adds a line about it.
        stderr = [stderr.replace(/^Sandbox keeper received fatal signal \d+\n?/m, ''), stopped].filter(Boolean).join('\n');
    } else if (run?.code == null && run?.signal && !stderr) {
        stderr = `Process terminated (${run.signal})`;
    }
    return { stdout, stderr, exitCode };
}

export interface PistonConfig {
    apiUrl: string; // e.g. https://emkc.org/api/v2/piston
    apiKey?: string; // optional bearer for self-hosted instances behind a gateway
}

export class PistonExecutor implements CodeExecutor {
    constructor(private config: PistonConfig) {}

    // /runtimes is the cheapest endpoint that proves the engine is up AND has
    // languages installed -- a fresh container answers but runs nothing.
    async health(): Promise<{ ok: boolean; detail?: string }> {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5_000);
        try {
            const headers: Record<string, string> = {};
            if (this.config.apiKey) headers['Authorization'] = this.config.apiKey;
            const response = await fetch(`${this.config.apiUrl}/runtimes`, { headers, signal: controller.signal });
            if (!response.ok) return { ok: false, detail: `HTTP ${response.status}` };
            const runtimes = await response.json() as PistonRuntime[];
            if (!Array.isArray(runtimes) || runtimes.length === 0) return { ok: false, detail: 'no runtimes installed' };
            const missing = Object.values(RUNTIMES).filter(required => !runtimes.some(runtime => runtime.language === required.language && runtime.version === required.version));
            if (missing.length) return { ok: false, detail: `Install supported runtimes: ${[...new Set(missing.map(runtime => `${runtime.language}@${runtime.version}`))].join(', ')}` };
            return { ok: true, detail: `${runtimes.length} runtimes` };
        } catch (err) {
            return { ok: false, detail: (err as Error).message };
        } finally {
            clearTimeout(timeout);
        }
    }

    async execute({ language, code, stdin }: ExecRequest): Promise<ExecResult> {
        const runtime = runtimeFor(language);
        if (!runtime) {
            return { stdout: '', stderr: `Unsupported language: ${language}`, exitCode: 1 };
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.config.apiKey) headers['Authorization'] = this.config.apiKey;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 35_000);
        try {
            const response = await fetch(`${this.config.apiUrl}/execute`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    language: runtime.language,
                    version: runtime.version,
                    files: [{ content: code }],
                    stdin: stdin ?? "",
                    // No time limits here: they are set per language in Piston's own config
                    // (docker/piston/docker-compose.yml), and it rejects any request above them.
                    run_memory_limit: 256000000,
                }),
                signal: controller.signal,
            });
            if (!response.ok) {
                logger.warn({ status: response.status }, 'piston request failed');
                return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
            }
            return normalizePistonResponse(await response.json() as PistonResponse);
        } catch (err) {
            logger.error({ err }, 'piston request error');
            return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
        } finally {
            clearTimeout(timeout);
        }
    }
}
