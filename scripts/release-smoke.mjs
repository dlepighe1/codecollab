// Exercise the compiled artifact, not tsx. Redis enables restart-persistence checks
// in CI; without it this is explicitly an in-memory local smoke test.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import { HocuspocusProvider } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import IORedis from 'ioredis';

const port = process.env.RELEASE_TEST_PORT || '3197';
const base = `http://127.0.0.1:${port}`;
const redisUrl = process.env.RELEASE_TEST_REDIS_URL || '';
const room = `release-${randomUUID()}`;
const userId = `dev-${randomUUID()}`;
const redis = redisUrl ? new IORedis(redisUrl, { maxRetriesPerRequest: 1 }) : null;
let child;
let socket;
let provider;
async function until(check, label, timeout = 15000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        if (await check()) return;
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out: ${label}`);
}
async function start() {
    child = spawn(process.execPath, ['dist-server/index.mjs'], {
        stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, NODE_ENV: 'test', DEV_MODE: 'true', PORT: port,
            EXECUTOR: 'disabled', DEPLOYMENT_MODE: 'showcase', EXEC_WORKER: 'false',
            MULTI_INSTANCE: 'false', PROFILE_STORAGE: 'redis', REDIS_URL: redisUrl,
            ALLOWED_ORIGINS: base, OPENROUTER_API_KEY: '', LOG_LEVEL: 'silent' },
    });
    // No source/secret dump on failure; the child only writes diagnostics to stderr.
    child.stderr.on('data', data => process.stderr.write(data));
    await until(async () => {
        if (child.exitCode !== null) throw new Error('Compiled server exited before readiness');
        try { return (await fetch(`${base}/ready`)).ok; } catch { return false; }
    }, 'compiled server readiness');
}
async function stop() {
    provider?.destroy(); provider = null;
    socket?.disconnect(); socket = null;
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    const deadline = setTimeout(() => child?.kill('SIGKILL'), 28000);
    await exited; clearTimeout(deadline);
}
async function join() {
    socket = io(base, { transports: ['websocket'], autoConnect: false,
        auth: { devUser: { id: userId, name: 'Release smoke', plan: 'pro' } } });
    const state = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Room admission timed out')), 12000);
        socket.once('room-state', value => { clearTimeout(timeout); resolve(value); });
        socket.once('connect_error', error => { clearTimeout(timeout); reject(error); });
        socket.once('join-denied', ({ reason }) => { clearTimeout(timeout); reject(new Error(`Room admission denied: ${reason}`)); });
    });
    socket.on('connect', () => socket.emit('join-room', { roomId: room, config: { language: 'javascript', name: 'Release check', type: 'Collab' } }));
    socket.connect(); await state;
    const document = new Y.Doc();
    provider = new HocuspocusProvider({ url: `${base.replace('http', 'ws')}/collaboration`,
        name: room, document, token: `dev:${userId}`, WebSocketPolyfill: WebSocket });
    await until(() => provider.synced, 'document synchronization');
    return document;
}
try {
    // Never stop or reuse a server that was already listening on the test port.
    let occupied = false;
    try { await fetch(`${base}/live`, { signal: AbortSignal.timeout(1000) }); occupied = true; } catch { /* expected */ }
    if (occupied) throw new Error('RELEASE_TEST_PORT is occupied; choose another port');
    await start();
    const ready = await (await fetch(`${base}/ready`)).json();
    assert.equal(ready.capabilities.execution, 'disabled');
    assert.equal((await fetch(`${base}/api/profile`)).status, 401);
    const document = await join();
    assert.match(document.getText('file:main').toString(), /Hello CodeCollab/);
    document.getText('file:main').insert(0, '// release persistence check\n');
    await until(() => !provider.hasUnsyncedChanges, 'edit acknowledgment');
    const result = await socket.timeout(5000).emitWithAck('execute-code', { roomId: room, fileId: 'main' });
    assert.equal(result.kind, 'executor-down');
    assert.match(result.stderr, /disabled/);
    const submission = await fetch(`${base}/api/challenges/two-sum/submit`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dev-User': userId, 'X-Dev-Plan': 'pro' },
        body: JSON.stringify({ code: 'console.log([0,1])' }),
    });
    assert.equal(submission.status, 503);
    if (redis) {
        // Observe an actual stored update before terminating (Windows does not
        // deliver POSIX SIGTERM). This proves persisted restart recovery, not zero-loss crash durability.
        await until(async () => {
            const raw = await redis.hget(`room:${room}:state`, 'ydoc');
            if (!raw) return false;
            const saved = new Y.Doc(); Y.applyUpdate(saved, Buffer.from(raw, 'base64'));
            return saved.getText('file:main').toString().includes('release persistence check');
        }, 'durable snapshot');
        await stop(); await start();
        assert.match((await join()).getText('file:main').toString(), /release persistence check/);
    }
    console.log(`PASS: compiled server, collaborative edit, anonymous rejection, disabled Run and judging${redis ? ', Redis-backed restart recovery' : ' (memory; restart persistence not tested)'}`);
} finally {
    await stop();
    if (redis) {
        // Only keys belonging to this run; never FLUSHDB or wildcard-delete data.
        await redis.del(...['config', 'state', 'users', 'slots', 'pending', 'tombstone'].map(suffix => `room:${room}:${suffix}`), `user:${userId}:rooms`, `profile:${userId}`, `settings:${userId}`, `usage:${userId}:${new Date().toISOString().slice(0, 10)}`);
        await redis.quit();
    }
}
