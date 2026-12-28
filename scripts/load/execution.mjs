// Load test for code execution: Socket.IO `execute-code` -> queue -> Piston -> ack.
//
//   MODE=redis      Redis queue plus 1, 2, 4 and 8 worker processes (EXEC_WORKER=true)
//   MODE=inprocess  the default path, no worker (EXEC_WORKER unset)
//
// Needs a disposable Redis and a running Piston; starts its own server and workers.
// Per-user run limits (5/min, 50/day) are reset in the test Redis before each run,
// because they would otherwise cap the load long before the queue or Piston does.
// Run the two modes one after the other: they share one Piston.
// See scripts/load/README.md.
import { io } from 'socket.io-client';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import Redis from 'ioredis';
import { spawn, execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { mkdirSync, appendFileSync, writeFileSync, openSync } from 'node:fs';
import os from 'node:os';

const mode = process.env.MODE || 'redis';
if (!['redis', 'inprocess'].includes(mode)) throw new Error('MODE must be redis or inprocess');
const list = (value, fallback) => (value || fallback).split(',').map(Number);
const port = Number(process.env.LOAD_PORT || 3101);
const base = `http://127.0.0.1:${port}`;
const redisUrl = process.env.LOAD_REDIS_URL || 'redis://127.0.0.1:16379';
const redisTarget = new URL(redisUrl);
if (!['localhost', '127.0.0.1'].includes(redisTarget.hostname) || ['', '6379'].includes(redisTarget.port)) {
  throw new Error('Use a disposable local Redis on a port other than 6379');
}
const pistonUrl = process.env.PISTON_API_URL || 'http://localhost:2000/api/v2';
const workerCounts = mode === 'redis' ? list(process.env.LOAD_WORKERS, '1,2,4,8') : [0];
const levels = list(process.env.LOAD_LEVELS, '10,50');
const seconds = Number(process.env.LOAD_SECONDS || 15);
const users = Math.max(...levels);
const out = process.env.LOAD_OUT || 'test-results/load/execution';
mkdirSync(out, { recursive: true });
const rawFile = `${out}/${mode}-runs.jsonl`;
const sampleFile = `${out}/${mode}-samples.jsonl`;
writeFileSync(rawFile, ''); writeFileSync(sampleFile, '');

const run = `exec-${Date.now().toString(36)}`;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const children = [];
const clients = [];
const redis = new Redis(redisUrl);
const report = { run, mode, startedAt: new Date().toISOString(), users, secondsPerLevel: seconds,
  environment: { node: process.version, cpu: os.cpus()[0].model.trim(), logicalCpus: os.cpus().length, pistonUrl },
  pistonDirect: {}, levels: [], errors: [] };

// Small CPU loop, then a line only this user can produce.
const programs = {
  python: marker => `total = 0\nfor i in range(200000):\n    total += i\nprint("${marker}", total)\n`,
  javascript: marker => `let total = 0;\nfor (let i = 0; i < 200000; i++) total += i;\nconsole.log("${marker}", total);\n`,
  java: marker => `public class Main {\n  public static void main(String[] args) {\n    long total = 0;\n    for (int i = 0; i < 200000; i++) total += i;\n    System.out.println("${marker} " + total);\n  }\n}\n`,
};
const versions = { python: '3.12.0', javascript: '20.11.1', java: '15.0.2' };
const mix = ['python', 'javascript', 'python', 'javascript', 'java']; // 40/40/20
const expected = marker => `${marker} 19999900000`;

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => sorted.length ? Math.round(sorted[Math.ceil(sorted.length * p) - 1]) : null;
  return { count: sorted.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
}
function start(name, args, extraEnv) {
  const log = openSync(`${out}/${mode}-${name}.log`, 'w');
  // Only what is listed here: never the developer's own .env or provider keys.
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP,
    NODE_ENV: 'development', DEV_MODE: 'true', REDIS_URL: redisUrl, EXECUTOR: 'piston',
    PISTON_API_URL: pistonUrl, PROFILE_STORAGE: 'redis', LOG_LEVEL: 'warn', ...extraEnv };
  const child = spawn(process.execPath, args, { env, stdio: ['ignore', log, log] });
  child.on('exit', code => { if (!stopping) report.errors.push(`${name} exited early (${code})`); });
  children.push(child);
  return child;
}
let stopping = false;
async function waitFor(check, label, timeout = 30000) {
  const end = Date.now() + timeout;
  while (!(await check().catch(() => false))) {
    if (Date.now() > end) throw new Error(`Timeout: ${label}`);
    await pause(100);
  }
}
const once = (socket, name) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`Timeout: ${name}`)), 20000);
  socket.once(name, value => { clearTimeout(timer); resolve(value); });
  socket.once('connect_error', error => { clearTimeout(timer); reject(error); });
});

async function connect(n) {
  const language = mix[n % mix.length];
  const id = `dev-${run}-${n}`, room = `${run}-${n}`, marker = `ok-${run}-${n}`;
  const socket = io(base, { autoConnect: false, transports: ['websocket'], reconnection: false,
    auth: { devUser: { id, name: id } } });
  const client = { id, room, marker, language, socket, doc: new Y.Doc() };
  clients[n] = client;
  const connected = once(socket, 'connect'); socket.connect(); await connected;
  const state = once(socket, 'room-state');
  socket.emit('join-room', { roomId: room, config: { language, name: 'Load test', type: 'Collab' } });
  client.fileId = (await state).files[0].id;
  let synced = false;
  client.transport = new HocuspocusProviderWebsocket({ url: `${base.replace('http', 'ws')}/collaboration`, WebSocketPolyfill: WebSocket });
  client.provider = new HocuspocusProvider({ websocketProvider: client.transport, name: room, document: client.doc,
    token: `dev:${id}`, onSynced: ({ state: done }) => { synced = done; } });
  client.provider.attach();
  await waitFor(async () => synced, 'document sync');
  const text = client.doc.getText(`file:${client.fileId}`);
  client.doc.transact(() => { text.delete(0, text.length); text.insert(0, programs[language](marker)); });
  await waitFor(async () => !client.provider.hasUnsyncedChanges, 'program upload');
}

async function execute(client, label, began) {
  await redis.del(`ratelimit:exec:${client.id}`, `quota:exec:${client.id}:${new Date().toISOString().slice(0, 10)}`);
  const sent = performance.now();
  const ack = await new Promise(resolve => client.socket.timeout(60000).emit('execute-code',
    { roomId: client.room, fileId: client.fileId }, (error, value) => resolve(error ? { kind: 'no-ack', stderr: String(error) } : value)));
  const row = { level: label, user: client.id, language: client.language, atMs: Math.round(sent - began),
    ms: +(performance.now() - sent).toFixed(1), kind: ack.kind, correct: ack.stdout?.trim() === expected(client.marker),
    ...(ack.kind === 'success' ? {} : { stderr: String(ack.stderr).slice(0, 300) }) };
  appendFileSync(rawFile, `${JSON.stringify(row)}\n`);
  return row;
}

function summarize(label, workers, concurrency, rows, elapsedMs, depth) {
  const good = rows.filter(row => row.kind === 'success' && row.correct);
  const kinds = {};
  for (const row of rows) kinds[row.kind] = (kinds[row.kind] || 0) + 1;
  const level = { label, workers, concurrency, attempts: rows.length, correct: good.length,
    wrongOutput: rows.filter(row => row.kind === 'success' && !row.correct).length, kinds,
    durationSeconds: +(elapsedMs / 1000).toFixed(1), runsPerSecond: +(good.length / (elapsedMs / 1000)).toFixed(2),
    latencyMs: stats(good.map(row => row.ms)),
    byLanguage: Object.fromEntries(Object.keys(programs).map(lang => [lang, stats(good.filter(r => r.language === lang).map(r => r.ms))])),
    maxQueued: Math.max(0, ...depth) };
  report.levels.push(level);
  console.log(JSON.stringify(level));
}

async function sampled(label, work) {
  const depth = [];
  let active = true;
  const queue = (async () => { while (active) { depth.push(await redis.llen('exec:jobs')); await pause(200); } })();
  const docker = (async () => {
    while (active) {
      const line = await new Promise(resolve => execFile('docker', ['stats', '--no-stream', '--format', '{{json .}}', 'codecollab-piston'],
        (error, stdout) => resolve(error ? null : stdout.trim())));
      if (line) { const s = JSON.parse(line); appendFileSync(sampleFile, `${JSON.stringify({ level: label, at: new Date().toISOString(), cpu: s.CPUPerc, memory: s.MemUsage, pids: s.PIDs, queued: depth.at(-1) })}\n`); }
      await pause(1000);
    }
  })();
  const result = await work();
  active = false;
  await Promise.all([queue, docker]);
  return { result, depth };
}

try {
  // Engine on its own, one at a time: the floor for everything below.
  for (const [language, program] of Object.entries(mode === 'redis' ? programs : {})) {
    const times = [];
    for (let i = 0; i < 10; i++) {
      const began = performance.now();
      const response = await fetch(`${pistonUrl}/execute`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, version: versions[language], files: [{ content: program('direct') }] }) });
      const body = await response.json();
      if (body.run?.stdout?.trim() !== expected('direct')) throw new Error(`Piston check failed for ${language}: ${JSON.stringify(body).slice(0, 300)}`);
      times.push(performance.now() - began);
    }
    report.pistonDirect[language] = stats(times);
  }
  console.log('piston direct', JSON.stringify(report.pistonDirect));

  start('server', ['--enable-source-maps', 'dist-server/index.mjs'], { PORT: String(port), ...(mode === 'redis' ? { EXEC_WORKER: 'true' } : {}) });
  await waitFor(async () => (await (await fetch(`${base}/health`)).json()).storage === 'redis', 'server on Redis');
  // Joining is setup, not measured: reset the per-IP handshake limiter (30 at once) between batches.
  for (let n = 0; n < users; n += 10) {
    const keys = await redis.keys('ratelimit:handshake:*');
    if (keys.length) await redis.del(...keys);
    await Promise.all(Array.from({ length: Math.min(10, users - n) }, (_, i) => connect(n + i)));
  }
  console.log(`${users} users connected`);

  let running = 0;
  for (const workers of workerCounts) {
    while (running < workers) { running++; start(`worker-${running}`, ['--enable-source-maps', 'dist-server/worker.mjs'], { WORKER_ID: `${run}-w${running}` }); }
    if (workers) await waitFor(async () => (await redis.zcard('exec:workers')) >= workers, `${workers} workers`);
    for (const concurrency of levels) {
      const label = `w${workers}-c${concurrency}`;
      const began = performance.now();
      const { result: rows, depth } = await sampled(label, async () => {
        const all = [];
        // Each user presses Run again as soon as the last result arrives.
        await Promise.all(clients.slice(0, concurrency).map(async client => {
          while (performance.now() - began < seconds * 1000) {
            const row = await execute(client, label, began);
            all.push(row);
            if (row.kind !== 'success') await pause(250);
          }
        }));
        report.lastElapsed = performance.now() - began;
        return all;
      });
      summarize(label, workers, concurrency, rows, report.lastElapsed, depth);
      await pause(1000);
    }
  }

  // Everyone presses Run three times at once: more than the queue admits.
  const label = `w${running}-burst${users * 3}`;
  const began = performance.now();
  const { result: rows, depth } = await sampled(label, async () => {
    const all = await Promise.all([0, 1, 2].flatMap(() => clients.map(client => execute(client, label, began))));
    report.lastElapsed = performance.now() - began;
    return all;
  });
  summarize(label, running, users * 3, rows, report.lastElapsed, depth);
  if (mode === 'redis') report.leftovers = { jobs: await redis.llen('exec:jobs'), processing: await redis.llen('exec:processing'), dead: await redis.llen('exec:dead') };
} catch (error) { report.errors.push(error.message); }
finally {
  stopping = true;
  delete report.lastElapsed;
  for (const client of clients.filter(Boolean)) { client.provider?.destroy(); client.transport?.destroy(); client.socket.close(); }
  for (const child of children) child.kill();
  await redis.quit();
  report.finishedAt = new Date().toISOString();
  writeFileSync(`${out}/${mode}-summary.json`, JSON.stringify(report, null, 2));
  console.log('leftovers', JSON.stringify(report.leftovers), 'errors', JSON.stringify(report.errors));
  process.exit(report.errors.length ? 1 : 0);
}
