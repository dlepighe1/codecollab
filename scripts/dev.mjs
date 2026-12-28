// One-command dev runner.
//
// Problem it solves: on Windows, Ctrl+C on `npm run server` / `npm run dev` often
// leaves the real listener (a tsx/vite grandchild) alive, squatting ports 3000/3001,
// so the next start dies with EADDRINUSE and the client wanders to a random port.
//
// This script (a) frees 3000/3001 of any stale process first, (b) starts the server
// (3001) and Vite client (3000) together, and (c) on Ctrl+C kills BOTH process trees
// (grandchildren included) so nothing is left squatting.
//
// Usage:
//   node scripts/dev.mjs              # free ports, then run server + client
//   node scripts/dev.mjs --kill-only  # just free the ports and exit (npm run stop)
//
// Env passthrough: run `$env:EXECUTOR='mock'; $env:REDIS_URL=''; npm run dev:all`
// for a no-Docker run (in-memory store + mock executor). Otherwise .env applies.

import { spawn, execSync } from 'node:child_process';

const isWin = process.platform === 'win32';
const PORTS = [3000, 3001];
const killOnly = process.argv.includes('--kill-only');

function pidsOnPort(port) {
    const pids = new Set();
    try {
        if (isWin) {
            const out = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
            for (const line of out.split('\n')) {
                const m = line.match(/LISTENING\s+(\d+)\s*$/);
                if (m) pids.add(m[1]);
            }
        } else {
            const out = execSync(`lsof -ti tcp:${port} || true`, { encoding: 'utf8' });
            for (const pid of out.split('\n')) if (pid.trim()) pids.add(pid.trim());
        }
    } catch { /* nothing listening on this port */ }
    return [...pids];
}

function killTree(pid) {
    try {
        if (isWin) execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
        else execSync(`kill -9 ${pid}`, { stdio: 'ignore' });
    } catch { /* already gone */ }
}

function freePorts() {
    for (const port of PORTS) {
        for (const pid of pidsOnPort(port)) {
            killTree(pid);
            console.log(`[dev] freed port ${port} (killed pid ${pid})`);
        }
    }
}

freePorts();
if (killOnly) { console.log('[dev] ports 3000/3001 clear.'); process.exit(0); }

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    for (const c of children) if (c.pid) killTree(c.pid);
    // Belt-and-suspenders: also free by port scan, in case a grandchild (tsx/vite)
    // reparented and escaped the tree kill — this is exactly the zombie-listener case.
    freePorts();
    process.exit(code);
}

function run(name, args) {
    const c = spawn(isWin ? 'npm.cmd' : 'npm', args, { stdio: 'inherit', env: process.env, shell: isWin });
    c.on('exit', (exitCode) => { console.log(`[dev] ${name} exited (code ${exitCode})`); shutdown(exitCode ?? 0); });
    children.push(c);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run('server', ['run', 'server']);
run('client', ['run', 'dev']);
console.log('[dev] server → http://localhost:3001 · client → http://localhost:3000 · Ctrl+C stops both');
