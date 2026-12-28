import { describe, it, expect } from 'vitest';
import { ExecBusyError, InProcessExecQueue, RedisExecQueue } from '../services/execQueue';
import { validateDeployment } from '../../scripts/deployment-config.mjs';

const job = { language: 'javascript', code: '1' };

describe('a full execution queue reports busy, not broken', () => {
    it('in-process', async () => {
        const queue = new InProcessExecQueue({ execute: () => new Promise(() => {}) });
        for (let i = 0; i < 8; i++) void queue.submit(job);
        await expect(queue.submit(job)).rejects.toBeInstanceOf(ExecBusyError);
    });
    it('Redis queue at its length limit', async () => {
        const quit = async () => 'OK';
        const queue = new RedisExecQueue(
            { eval: async () => { throw new Error('Execution queue full'); }, lpush: async () => 1, quit },
            { subscribe: async () => 1, on: () => {}, quit });
        await expect(queue.submit(job)).rejects.toBeInstanceOf(ExecBusyError);
    });
});

describe('scaling configuration', () => {
    it('rejects values that would silently disable the limit', () => {
        const errors = (value: string) => validateDeployment({ MAX_ACTIVE_USERS: value }, 'server').filter((e: string) => e.includes('MAX_ACTIVE_USERS'));
        expect(errors('lots')).toHaveLength(1);
        expect(errors('100')).toHaveLength(0);
    });
});
