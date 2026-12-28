import { logger } from '../lib/logger';
import { Judge0Executor } from './judge0';
import { PistonExecutor } from './piston';

// The public emkc Piston API became whitelist-only in Feb 2026, so we default
// to a locally self-hosted Piston (see docker/piston/). Override with PISTON_API_URL.
// Note: self-hosted Piston serves /api/v2 directly (no /piston path segment that
// the emkc gateway used).
const DEFAULT_PISTON_URL = 'http://localhost:2000/api/v2';

export interface ExecRequest { language: string; code: string; stdin?: string; }
export interface ExecResult { stdout: string; stderr: string; exitCode: number; phase?: 'compile' | 'run'; }

export interface CodeExecutor {
    execute(req: ExecRequest): Promise<ExecResult>;
    // Cheap liveness probe for /ready. Optional: an executor that cannot answer
    // without burning a real submission simply omits it and reports "unknown".
    health?(): Promise<{ ok: boolean; detail?: string }>;
}

export class MockExecutor implements CodeExecutor {
    async health(): Promise<{ ok: boolean; detail?: string }> { return { ok: true, detail: 'mock' }; }

    async execute({ language }: ExecRequest): Promise<ExecResult> {
        return {
            stdout: `[Mock] Simulated ${language} run — configure JUDGE0_API_URL for real execution.\nHello CodeCollab!`,
            stderr: '',
            exitCode: 0,
        };
    }
}

export class DisabledExecutor implements CodeExecutor {
    async health() { return { ok: true, detail: 'disabled by deployment configuration' }; }
    async execute(_req: ExecRequest): Promise<ExecResult> {
        throw new Error('Code execution is disabled for this showcase.');
    }
}

export function createExecutor(): CodeExecutor {
    // Default to Piston: it runs real code with zero configuration.
    const kind = (process.env.EXECUTOR || 'piston').toLowerCase();
    const isProduction = process.env.DEV_MODE === 'false' || process.env.NODE_ENV === 'production';

    if (kind === 'disabled') {
        if (isProduction && process.env.DEPLOYMENT_MODE !== 'showcase') throw new Error('Disabled execution requires DEPLOYMENT_MODE=showcase');
        return new DisabledExecutor();
    }
    if (!['mock', 'piston', 'judge0'].includes(kind)) throw new Error('Unknown EXECUTOR configuration');

    if (kind === 'mock') {
        if (isProduction && process.env.ALLOW_MOCK_EXECUTOR !== 'true') {
            throw new Error('EXECUTOR=mock is disabled in production. Configure Piston or Judge0.');
        }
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
        if (isProduction && process.env.ALLOW_MOCK_EXECUTOR !== 'true') {
            throw new Error('JUDGE0_API_URL is required when EXECUTOR=judge0 in production.');
        }
        logger.warn('EXECUTOR=judge0 but JUDGE0_API_URL is empty — falling back to Mock executor');
        return new MockExecutor();
    }

    const apiUrl = process.env.PISTON_API_URL || DEFAULT_PISTON_URL;
    logger.info({ apiUrl }, 'using Piston executor');
    return new PistonExecutor({ apiUrl, apiKey: process.env.PISTON_API_KEY });
}
