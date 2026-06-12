import { logger } from '../lib/logger';
import { Judge0Executor } from './judge0';

export interface ExecRequest { language: string; code: string; }
export interface ExecResult { stdout: string; stderr: string; exitCode: number; }

export interface CodeExecutor {
    execute(req: ExecRequest): Promise<ExecResult>;
}

export class MockExecutor implements CodeExecutor {
    async execute({ language }: ExecRequest): Promise<ExecResult> {
        return {
            stdout: `[Mock] Simulated ${language} run — configure JUDGE0_API_URL for real execution.\nHello CodeCollab!`,
            stderr: '',
            exitCode: 0,
        };
    }
}

export function createExecutor(): CodeExecutor {
    const kind = process.env.EXECUTOR || (process.env.JUDGE0_API_URL ? 'judge0' : 'mock');
    if (kind === 'judge0' && process.env.JUDGE0_API_URL) {
        logger.info({ apiUrl: process.env.JUDGE0_API_URL }, 'using Judge0 executor');
        return new Judge0Executor({
            apiUrl: process.env.JUDGE0_API_URL,
            apiKey: process.env.JUDGE0_API_KEY,
            authHeader: process.env.JUDGE0_AUTH_HEADER,
        });
    }
    logger.info('using Mock executor (no JUDGE0_API_URL configured)');
    return new MockExecutor();
}
