import { describe, it, expect, vi, afterEach } from 'vitest';
import { runtimeFor, normalizePistonResponse, PistonExecutor } from '../services/piston';

describe('runtimeFor', () => {
    it('maps known languages including the c++ alias', () => {
        expect(runtimeFor('javascript')?.language).toBe('javascript');
        expect(runtimeFor('typescript')?.language).toBe('typescript');
        expect(runtimeFor('python')?.language).toBe('python');
        expect(runtimeFor('java')?.language).toBe('java');
        expect(runtimeFor('c++')?.language).toBe('c++');
        expect(runtimeFor('cpp')?.language).toBe('c++');
        expect(runtimeFor('go')?.language).toBe('go');
    });
    it('every runtime carries a concrete version', () => {
        expect(runtimeFor('python')?.version).toMatch(/^\d+\.\d+/);
    });
    it('returns null for unknown languages', () => {
        expect(runtimeFor('brainfuck')).toBeNull();
    });
});

describe('normalizePistonResponse', () => {
    it('decodes a successful run to its exit code', () => {
        const r = normalizePistonResponse({
            run: { stdout: 'hi\n', stderr: '', code: 0, signal: null, output: 'hi\n' },
        });
        expect(r).toEqual({ stdout: 'hi\n', stderr: '', exitCode: 0 });
    });
    it('surfaces compile errors with a non-zero exit', () => {
        const r = normalizePistonResponse({
            run: { stdout: '', stderr: '', code: null, signal: null, output: '' },
            compile: { stdout: '', stderr: 'main.cpp: error: expected ;', code: 1, output: 'main.cpp: error: expected ;' },
        });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toContain('main.cpp: error');
    });
    it('reports a terminating signal (e.g. timeout) when there is no exit code', () => {
        const r = normalizePistonResponse({
            run: { stdout: '', stderr: '', code: null, signal: 'SIGKILL', output: '' },
        });
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toContain('SIGKILL');
    });
    it('names a time limit instead of a bare signal', () => {
        const r = normalizePistonResponse({
            run: { stdout: '', stderr: '', code: null, signal: 'SIGKILL', status: 'TO', output: '' },
        });
        expect(r.stderr).toContain('Time limit exceeded');
    });
    it('explains an output limit and hides the sandbox internals', () => {
        const r = normalizePistonResponse({
            run: { stdout: 'part', stderr: 'Sandbox keeper received fatal signal 6\n', code: null, signal: 'SIGKILL', status: 'OL', output: '' },
        });
        expect(r.stdout).toBe('part');
        expect(r.stderr).toBe('Output limit exceeded. The program printed too much and was stopped.');
    });
    it('passes runtime stderr through with the process exit code', () => {
        const r = normalizePistonResponse({
            run: { stdout: 'partial', stderr: 'Traceback...', code: 1, signal: null, output: 'partial' },
        });
        expect(r).toEqual({ stdout: 'partial', stderr: 'Traceback...', exitCode: 1 });
    });
});

describe('PistonExecutor', () => {
    it('does not report ready when only some advertised runtimes are installed', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [{ language: 'python', version: '3.12.0' }] }));
        expect((await new PistonExecutor({ apiUrl: 'https://piston.test' }).health()).ok).toBe(false);
    });
    afterEach(() => vi.unstubAllGlobals());

    it('leaves time limits to the engine, which rejects requests above its own', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ run: { stdout: '', stderr: '', code: 0, output: '' } }) });
        vi.stubGlobal('fetch', fetchMock);
        const ex = new PistonExecutor({ apiUrl: 'https://piston.test' });
        await ex.execute({ language: 'java', code: '' });
        const body = JSON.parse(fetchMock.mock.calls[0][1].body);
        expect(body).not.toHaveProperty('run_timeout');
        expect(body).not.toHaveProperty('compile_timeout');
    });

    it('posts language, version and file content, returning the normalized result', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ run: { stdout: '42\n', stderr: '', code: 0, signal: null, output: '42\n' } }),
        });
        vi.stubGlobal('fetch', fetchMock);
        const ex = new PistonExecutor({ apiUrl: 'https://piston.test/api/v2/piston' });
        const result = await ex.execute({ language: 'python', code: 'print(42)' });
        expect(result).toEqual({ stdout: '42\n', stderr: '', exitCode: 0 });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://piston.test/api/v2/piston/execute');
        const body = JSON.parse(init.body);
        expect(body.language).toBe('python');
        expect(body.version).toMatch(/^\d+\.\d+/);
        expect(body.files[0].content).toBe('print(42)');
    });

    it('sends an Authorization header only when an apiKey is configured', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ run: { stdout: '', stderr: '', code: 0, signal: null, output: '' } }),
        });
        vi.stubGlobal('fetch', fetchMock);
        await new PistonExecutor({ apiUrl: 'https://piston.test/api/v2/piston', apiKey: 'secret' })
            .execute({ language: 'python', code: 'x' });
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('secret');
    });

    it('rejects unsupported languages without calling the API', async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        const ex = new PistonExecutor({ apiUrl: 'https://piston.test/api/v2/piston' });
        const result = await ex.execute({ language: 'brainfuck', code: 'x' });
        expect(result.stderr).toContain('Unsupported language');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns a friendly error on HTTP failure', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
        const ex = new PistonExecutor({ apiUrl: 'https://piston.test/api/v2/piston' });
        const result = await ex.execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Execution service');
    });

    it('returns a friendly error when the request throws', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
        const ex = new PistonExecutor({ apiUrl: 'https://piston.test/api/v2/piston' });
        const result = await ex.execute({ language: 'python', code: 'x' });
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Execution service');
    });
});
