import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseSSELine, OpenRouterProvider } from '../ai/openrouter';
import { MockAIProvider, createAIProvider } from '../ai/provider';

describe('parseSSELine', () => {
    it('extracts delta content', () => {
        const line = 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'hello' } }] });
        expect(parseSSELine(line)).toBe('hello');
    });
    it('returns null for [DONE], comments, and garbage', () => {
        expect(parseSSELine('data: [DONE]')).toBeNull();
        expect(parseSSELine(': OPENROUTER PROCESSING')).toBeNull();
        expect(parseSSELine('data: not-json')).toBeNull();
        expect(parseSSELine('')).toBeNull();
    });
});

describe('OpenRouterProvider fallback', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('falls back to the next model on 429', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({ ok: false, status: 429 })
            .mockResolvedValueOnce({ ok: true, json: async () => ({ choices: [{ message: { content: 'from model B' } }] }) });
        vi.stubGlobal('fetch', fetchMock);
        const provider = new OpenRouterProvider({ apiKey: 'k', models: ['model-a', 'model-b'] });
        expect(await provider.complete([{ role: 'user', content: 'hi' }])).toBe('from model B');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe('model-a');
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).model).toBe('model-b');
    });

    it('throws when all models fail', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
        const provider = new OpenRouterProvider({ apiKey: 'k', models: ['a', 'b'] });
        await expect(provider.complete([{ role: 'user', content: 'hi' }])).rejects.toThrow(/unavailable/);
    });

    it('uses an explicit model override without the chain', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: 'x' } }] }) });
        vi.stubGlobal('fetch', fetchMock);
        const provider = new OpenRouterProvider({ apiKey: 'k', models: ['a', 'b'] });
        await provider.complete([{ role: 'user', content: 'hi' }], { model: 'fast-model' });
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).model).toBe('fast-model');
    });
});

describe('provider factory', () => {
    const saved = { ...process.env };
    afterEach(() => { process.env = { ...saved }; });

    it('returns mock without a key', () => {
        delete process.env.OPENROUTER_API_KEY;
        expect(createAIProvider()).toBeInstanceOf(MockAIProvider);
    });
    it('returns OpenRouter with a key', () => {
        process.env.OPENROUTER_API_KEY = 'sk-test';
        expect(createAIProvider()).toBeInstanceOf(OpenRouterProvider);
    });
});

describe('MockAIProvider', () => {
    it('streams mock text', async () => {
        let acc = '';
        await new MockAIProvider().stream([], {}, (d) => { acc += d; });
        expect(acc).toContain('[Mock AI]');
    });
});
