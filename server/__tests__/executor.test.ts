import { describe, it, expect, afterEach } from 'vitest';
import { createExecutor, MockExecutor } from '../services/executor';
import { Judge0Executor } from '../services/judge0';

describe('createExecutor', () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; });

    it('returns MockExecutor when nothing is configured', () => {
        delete process.env.EXECUTOR; delete process.env.JUDGE0_API_URL;
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });

    it('returns Judge0Executor when JUDGE0_API_URL is set', () => {
        process.env.JUDGE0_API_URL = 'http://localhost:2358';
        delete process.env.EXECUTOR;
        expect(createExecutor()).toBeInstanceOf(Judge0Executor);
    });

    it('EXECUTOR=mock forces the mock even with a URL set', () => {
        process.env.JUDGE0_API_URL = 'http://localhost:2358';
        process.env.EXECUTOR = 'mock';
        expect(createExecutor()).toBeInstanceOf(MockExecutor);
    });
});

describe('MockExecutor', () => {
    it('returns canned output', async () => {
        const result = await new MockExecutor().execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('[Mock]');
    });
});
