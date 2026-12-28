import { logger } from '../lib/logger';
import type { CodeExecutor, ExecRequest, ExecResult } from './executor';

// Judge0 CE stable language IDs, keyed by the names the client sends.
const LANGUAGE_IDS: Record<string, number> = {
    'javascript': 63,
    'typescript': 74,
    'python': 71,
    'java': 62,
    'c++': 54,
    'cpp': 54,
    'go': 60,
};

export const languageIdFor = (language: string): number | null =>
    LANGUAGE_IDS[language] ?? null;

interface Judge0Response {
    stdout: string | null;
    stderr: string | null;
    compile_output: string | null;
    status: { id: number; description: string };
}

const fromB64 = (v: string | null): string => (v ? Buffer.from(v, 'base64').toString('utf8') : '');

export function normalizeJudge0Response(res: Judge0Response): ExecResult {
    const stdout = fromB64(res.stdout);
    let stderr = fromB64(res.stderr);
    const compile = fromB64(res.compile_output);
    if (compile) stderr = stderr ? `${compile}\n${stderr}` : compile;
    const accepted = res.status?.id === 3;
    if (!accepted && !stderr) stderr = res.status?.description || 'Execution failed';
    // Judge0 status id 6 = "Compilation Error" — the program never ran.
    const phase = res.status?.id === 6 ? 'compile' : undefined;
    return { stdout, stderr, exitCode: accepted ? 0 : 1, phase };
}

export interface Judge0Config {
    apiUrl: string;
    apiKey?: string;
    authHeader?: string; // default X-Auth-Token; X-RapidAPI-Key (RapidAPI); Authorization (Sulu)
}

export class Judge0Executor implements CodeExecutor {
    constructor(private config: Judge0Config) {}

    // Listing installed languages verifies the mappings without running a program.
    async health(): Promise<{ ok: boolean; detail?: string }> {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5_000);
        try {
            const headers: Record<string, string> = {};
            if (this.config.apiKey) headers[this.config.authHeader || 'X-Auth-Token'] = this.config.apiKey;
            const response = await fetch(`${this.config.apiUrl}/languages`, { headers, signal: controller.signal });
            if (!response.ok) return { ok: false, detail: `HTTP ${response.status}` };
            const languages = await response.json() as { id: number }[];
            const installed = new Set(Array.isArray(languages) ? languages.map(language => language.id) : []);
            const missing = [...new Set(Object.values(LANGUAGE_IDS))].filter(id => !installed.has(id));
            return missing.length ? { ok: false, detail: 'Execution provider does not expose every supported language.' } : { ok: true };
        } catch (err) {
            return { ok: false, detail: (err as Error).message };
        } finally {
            clearTimeout(timeout);
        }
    }

    async execute({ language, code, stdin }: ExecRequest): Promise<ExecResult> {
        const languageId = languageIdFor(language);
        if (languageId === null) {
            return { stdout: '', stderr: `Unsupported language: ${language}`, exitCode: 1 };
        }

        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (this.config.apiKey) headers[this.config.authHeader || 'X-Auth-Token'] = this.config.apiKey;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 35_000);
        try {
            const response = await fetch(`${this.config.apiUrl}/submissions?base64_encoded=true&wait=true`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    source_code: Buffer.from(code, 'utf8').toString('base64'),
                    language_id: languageId,
                    stdin: Buffer.from(stdin ?? "", "utf8").toString("base64"),
                    cpu_time_limit: 3,
                    wall_time_limit: 5,
                    memory_limit: 256000,
                    enable_network: false,
                }),
                signal: controller.signal,
            });
            if (!response.ok) {
                logger.warn({ status: response.status }, 'judge0 request failed');
                return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
            }
            return normalizeJudge0Response(await response.json() as Judge0Response);
        } catch (err) {
            logger.error({ err }, 'judge0 request error');
            return { stdout: '', stderr: 'Execution service unavailable — try again shortly.', exitCode: 1 };
        } finally {
            clearTimeout(timeout);
        }
    }
}
