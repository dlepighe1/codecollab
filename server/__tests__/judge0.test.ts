import { describe, it, expect, vi, afterEach } from 'vitest';
import { languageIdFor, normalizeJudge0Response, Judge0Executor } from '../services/judge0';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('languageIdFor', () => {
    it('maps known languages including the c++ alias', () => {
        expect(languageIdFor('javascript')).toBe(63);
        expect(languageIdFor('typescript')).toBe(74);
        expect(languageIdFor('python')).toBe(71);
        expect(languageIdFor('java')).toBe(62);
        expect(languageIdFor('c++')).toBe(54);
        expect(languageIdFor('cpp')).toBe(54);
        expect(languageIdFor('go')).toBe(60);
    });
    it('returns null for unknown languages', () => {
        expect(languageIdFor('brainfuck')).toBeNull();
    });
});

describe('normalizeJudge0Response', () => {
    it('decodes accepted runs to exit 0', () => {
        const r = normalizeJudge0Response({ stdout: b64('hi\n'), stderr: null, compile_output: null, status: { id: 3, description: 'Accepted' } });
        expect(r).toEqual({ stdout: 'hi\n', stderr: '', exitCode: 0 });
    });
    it('surfaces compile errors with exit 1', () => {
        const r = normalizeJudge0Response({ stdout: null, stderr: null, compile_output: b64('main.cpp: error'), status: { id: 6, description: 'Compilation Error' } });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toContain('main.cpp: error');
    });
    it('uses the status description when no stderr (e.g. TLE)', () => {
        const r = normalizeJudge0Response({ stdout: null, stderr: null, compile_output: null, status: { id: 5, description: 'Time Limit Exceeded' } });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toBe('Time Limit Exceeded');
    });
});

describe('Judge0Executor', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('posts a base64 submission and returns the normalized result', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ stdout: b64('42\n'), stderr: null, compile_output: null, status: { id: 3, description: 'Accepted' } }),
        });
        vi.stubGlobal('fetch', fetchMock);
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test', apiKey: 'k', authHeader: 'X-Auth-Token' });
        const result = await ex.execute({ language: 'python', code: 'print(42)' });
        expect(result).toEqual({ stdout: '42\n', stderr: '', exitCode: 0 });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('http://j0.test/submissions?base64_encoded=true&wait=true');
        expect(init.headers['X-Auth-Token']).toBe('k');
        expect(JSON.parse(init.body).language_id).toBe(71);
    });

    it('rejects unsupported languages without calling the API', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test' });
        const result = await ex.execute({ language: 'brainfuck', code: 'x' });
        expect(result.stderr).toContain('Unsupported language');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns a friendly error on HTTP failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
        const ex = new Judge0Executor({ apiUrl: 'http://j0.test' });
        const result = await ex.execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Execution service');
    });
});
