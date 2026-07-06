import { describe, it, expect, afterEach } from 'vitest';
import { createExecutor, MockExecutor } from '../services/executor';
import { Judge0Executor } from '../services/judge0';
import { PistonExecutor } from '../services/piston';

describe('createExecutor', () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; });

    it('defaults to PistonExecutor when nothing is configured', () => {
        delete process.env.EXECUTOR;
        delete process.env.JUDGE0_API_URL;
        delete process.env.PISTON_API_URL;
        expect(createExecutor()).toBeInstanceOf(PistonExecutor);
    });

    it('EXECUTOR=mock forces the mock', () => {
        process.env.EXECUTOR = 'mock';
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });

    it('EXECUTOR=judge0 with a URL returns Judge0Executor', () => {
        process.env.EXECUTOR = 'judge0';
        process.env.JUDGE0_API_URL = 'http://localhost:2358';
        expect(createExecutor()).toBeInstanceOf(Judge0Executor);
    });

    it('EXECUTOR=judge0 without a URL falls back to the mock', () => {
        process.env.EXECUTOR = 'judge0';
        delete process.env.JUDGE0_API_URL;
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });

    it('EXECUTOR=piston with a self-hosted URL returns PistonExecutor', () => {
        process.env.EXECUTOR = 'piston';
        process.env.PISTON_API_URL = 'http://localhost:2000/api/v2/piston';
        expect(createExecutor()).toBeInstanceOf(PistonExecutor);
    });
});

describe('MockExecutor', () => {
    it('returns canned output', async () => {
        const result = await new MockExecutor().execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('[Mock]');
    });
});
