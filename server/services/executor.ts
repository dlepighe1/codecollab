import { logger } from '../lib/logger';
import { Judge0Executor } from './judge0';
import { PistonExecutor } from './piston';

// The public emkc Piston API became whitelist-only in Feb 2026, so we default
// to a locally self-hosted Piston (see docker/piston/). Override with PISTON_API_URL.
// Note: self-hosted Piston serves /api/v2 directly (no /piston path segment that
// the emkc gateway used).
const DEFAULT_PISTON_URL = 'http://localhost:2000/api/v2';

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
    // Default to Piston: it runs real code with zero configuration.
    const kind = (process.env.EXECUTOR || 'piston').toLowerCase();

    if (kind === 'mock') {
        logger.info('using Mock executor (EXECUTOR=mock)');
        return new MockExecutor();
    }

    if (kind === 'judge0') {
        if (process.env.JUDGE0_API_URL) {
            logger.info({ apiUrl: process.env.JUDGE0_API_URL }, 'using Judge0 executor');
            return new Judge0Executor({
                apiUrl: process.env.JUDGE0_API_URL,
                apiKey: process.env.JUDGE0_API_KEY,
                authHeader: process.env.JUDGE0_AUTH_HEADER,
            });
        }
        logger.warn('EXECUTOR=judge0 but JUDGE0_API_URL is empty — falling back to Mock executor');
        return new MockExecutor();
    }

    const apiUrl = process.env.PISTON_API_URL || DEFAULT_PISTON_URL;
    logger.info({ apiUrl }, 'using Piston executor');
    return new PistonExecutor({ apiUrl, apiKey: process.env.PISTON_API_KEY });
}
