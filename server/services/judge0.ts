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
    return { stdout, stderr, exitCode: accepted ? 0 : 1 };
}

export interface Judge0Config {
    apiUrl: string;
    apiKey?: string;
    authHeader?: string; // default X-Auth-Token; X-RapidAPI-Key (RapidAPI); Authorization (Sulu)
}

export class Judge0Executor implements CodeExecutor {
    constructor(private config: Judge0Config) {}

    async execute({ language, code }: ExecRequest): Promise<ExecResult> {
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
