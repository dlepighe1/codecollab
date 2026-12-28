import { io } from 'socket.io-client';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import WebSocket from 'ws';
import * as Y from 'yjs';
import Redis from 'ioredis';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import net from 'node:net';
import { Transform } from 'node:stream';

let base = process.env.LOAD_URL || 'http://127.0.0.1:3101';
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(base)) throw new Error('Development identities are only allowed against loopback servers');
const users = Number(process.env.LOAD_USERS || 25);
const rounds = Number(process.env.LOAD_ROUNDS || 15);
const arrivalMs = Number(process.env.LOAD_ARRIVAL_MS || 1100);
const delay = Number(process.env.LOAD_DELAY_MS || 0);
const seedBytes = Number(process.env.LOAD_SEED_BYTES || 10240);
if (![users, rounds, arrivalMs, delay, seedBytes].every(Number.isFinite) || users < 2 || users > 250 || rounds < 1 || rounds > 3600 || arrivalMs < 0 || delay < 0 || seedBytes < 0 || seedBytes > 500000) throw new Error('Invalid bounded workload configuration');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 20000) {
  const end = Date.now() + timeout;
  while (!fn()) { if (Date.now() > end) throw new Error(`Timeout: ${label}`); await pause(10); }
}
function event(socket, name, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const finish = (error, value) => { clearTimeout(timer); socket.off(name, success); socket.off('connect_error', failed); socket.off('join-denied', denied); error ? reject(error) : resolve(value); };
    const success = value => finish(null, value);
    const failed = error => finish(error);
    const denied = value => finish(new Error(value.reason));
    const timer = setTimeout(() => finish(new Error(`Timeout: ${name}`)), timeout);
    socket.once(name, success); socket.once('connect_error', failed); socket.once('join-denied', denied);
  });
}
const clients = [], rooms = [], samples = { join: [], edit: [], board: [], awareness: [], reconnect: [] };
const errors = [];
const editRows = []; // one per edit seen by a peer, written to LOAD_SAMPLES
const loopDelay = monitorEventLoopDelay({ resolution: 10 });
let editingCpu, editingStarted;
const run = `load-${Date.now().toString(36)}`;
let redis;
let proxy;
const proxySockets = new Set();
function attach(client) {
  client.synced = false;
  client.transport = new HocuspocusProviderWebsocket({ url: `${base.replace(/^http/, 'ws')}/collaboration`, WebSocketPolyfill: WebSocket });
  client.provider = new HocuspocusProvider({ websocketProvider: client.transport, name: client.room,
    document: client.doc, token: `dev:${client.id}`,
    onSynced: ({ state }) => { client.synced = state; },
    onAuthenticationFailed: ({ reason }) => errors.push(`Authentication: ${reason}`) });
  client.provider.attach();
}
function detach(client) { client.provider.destroy(); client.transport.destroy(); }
const snapshot = doc => JSON.stringify({ text: doc.getText('file:main').toString(), board: [...doc.getMap('tldraw').entries()].sort(([a], [b]) => a.localeCompare(b)) });
const shape = (id, x) => ({ id, typeName: 'shape', type: 'geo', x, y: 10, rotation: 0,
  index: 'a1', parentId: 'page:page', isLocked: false, opacity: 1, meta: {},
  props: { geo: 'rectangle', w: 100, h: 100, color: 'black', fill: 'none', dash: 'draw', size: 'm', font: 'draw', align: 'middle', verticalAlign: 'middle', growY: 0, url: '', scale: 1, labelColor: 'black', richText: { type: 'doc', content: [{ type: 'paragraph' }] } } });
const began = performance.now();
const report = { run, users, rounds, arrivalMs, injectedOneWayDelayMs: delay, seedBytes,
  environment: { node: process.version, cpu: os.cpus()[0].model, logicalCpus: os.cpus().length },
  checks: {}, errors, metrics: {} };
try {
  if (delay) {
    const target = new URL(base);
    proxy = net.createServer(client => {
      const upstream = net.connect(Number(target.port), target.hostname);
      proxySockets.add(client); proxySockets.add(upstream);
      const delayed = () => new Transform({ transform(chunk, encoding, callback) {
        setTimeout(() => callback(null, chunk), delay);
      } });
      client.pipe(delayed()).pipe(upstream); upstream.pipe(delayed()).pipe(client);
      client.on('error', () => upstream.destroy()); upstream.on('error', () => client.destroy());
      client.on('close', () => { proxySockets.delete(client); upstream.destroy(); });
      upstream.on('close', () => { proxySockets.delete(upstream); client.destroy(); });
    });
    await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${proxy.address().port}`;
  }
  const health = await (await fetch(`${base}/health`)).json();
  if (health.storage !== 'redis') throw new Error('This durability test requires isolated Redis');
  const redisUrl = process.env.LOAD_REDIS_URL || 'redis://127.0.0.1:16379';
  if (!['localhost', '127.0.0.1'].includes(new URL(redisUrl).hostname)) throw new Error('Only local test Redis is supported');
  redis = new Redis(redisUrl);
  // Space authentication attempts so one local IP does not exhaust the unchanged limiter.
  for (let n = 0; n < users; n++) {
    // Optional: joining is setup, so skip the per-IP connection limiter in the disposable Redis.
    if (process.env.LOAD_RESET_HANDSHAKE === 'true') { const keys = await redis.keys('ratelimit:handshake:*'); if (keys.length) await redis.del(...keys); }
    const room = `${run}-${Math.floor(n / 4)}`;
    const id = `dev-${run}-${n}`;
    const client = { id, room, doc: new Y.Doc(), socket: io(base, { autoConnect: false,
      transports: ['websocket'], reconnection: false, auth: { devUser: { id, name: id } } }) };
    clients.push(client);
    const start = performance.now();
    const connected = event(client.socket, 'connect'); client.socket.connect(); await connected;
    const state = event(client.socket, 'room-state');
    if (n % 4 === 0) rooms.push({ id: room, host: client });
    client.socket.emit('join-room', { roomId: room, config: { language: 'javascript', name: 'Load test', type: 'Collab' } });
    await state;
    attach(client); await until(() => client.synced, 'initial document sync');
    samples.join.push(performance.now() - start);
    if (n < users - 1) await pause(arrivalMs);
  }
  console.log(`${users} users synchronized in ${rooms.length} shared rooms`);
  const groups = rooms.map(room => clients.filter(client => client.room === room.id));
  // Keep a partial last room; exclude singleton rooms only from peer-latency sampling.
  for (const group of groups) group[0].doc.getText('file:main').insert(0, 'x'.repeat(seedBytes));
  await Promise.all(groups.map(group => until(() => group.every(c => snapshot(c.doc) === snapshot(group[0].doc)), 'large document seed')));
  loopDelay.enable(); editingCpu = process.cpuUsage(); editingStarted = performance.now();
  report.editingStartedAt = new Date().toISOString();
  for (let round = 0; round < rounds; round++) {
    await Promise.all(groups.filter(g => g.length > 1).map(async group => {
      // Concurrent writers per shared room; measure every change at every remote peer.
      await Promise.all(group.map(async (writer, index) => {
        const marker = `\n// ${writer.id}:${round}\n`;
        const key = `shape:${writer.id}-${round}`;
        const start = performance.now();
        writer.doc.transact(() => {
          const text = writer.doc.getText('file:main'); text.insert(text.length, marker);
          writer.doc.getMap('tldraw').set(key, shape(key, round * 10));
        });
        writer.provider.awareness.setLocalStateField('user', { id: writer.id, name: writer.id, color: '#ff0000', loadRound: round });
        await Promise.all(group.filter(c => c !== writer).map(async peer => {
          await until(() => peer.doc.getText('file:main').toString().includes(marker), 'remote edit');
          const ms = performance.now() - start;
          samples.edit.push(ms);
          editRows.push({ round, room: writer.room, writer: writer.id, peer: peer.id, ms: +ms.toFixed(2) });
          await until(() => peer.doc.getMap('tldraw').has(key), 'remote board creation');
          samples.board.push(performance.now() - start);
          await until(() => [...peer.provider.awareness.getStates().values()].some(s => s.user?.id === writer.id && s.user?.loadRound === round), 'remote awareness');
          samples.awareness.push(performance.now() - start);
        }));
        const moved = performance.now();
        writer.doc.getMap('tldraw').set(key, shape(key, 100 + index));
        await Promise.all(group.filter(c => c !== writer).map(async peer => {
          await until(() => peer.doc.getMap('tldraw').get(key)?.x === 100 + index, 'remote board move');
          samples.board.push(performance.now() - moved);
        }));
        const removed = performance.now(); writer.doc.getMap('tldraw').delete(key);
        await Promise.all(group.filter(c => c !== writer).map(async peer => {
          await until(() => !peer.doc.getMap('tldraw').has(key), 'remote board deletion');
          samples.board.push(performance.now() - removed);
        }));
      }));
    }));
    await pause(500);
  }
  report.editingFinishedAt = new Date().toISOString();
  const used = process.cpuUsage(editingCpu);
  // A busy generator notices edits late, which inflates the measured delay.
  report.generator = { cpuPercentOfOneCore: (used.user + used.system) / 10 / (performance.now() - editingStarted),
    eventLoopP50Ms: loopDelay.percentile(50) / 1e6, eventLoopP95Ms: loopDelay.percentile(95) / 1e6, eventLoopMaxMs: loopDelay.max / 1e6 };
  loopDelay.disable();
  await Promise.all(groups.map(group => until(() => group.every(c => snapshot(c.doc) === snapshot(group[0].doc)), 'final convergence')));
  report.checks.concurrentConvergence = true;
  // Offline edits must merge on reconnect. Socket.IO membership remains valid.
  for (const group of groups.filter(g => g.length > 1)) {
    const client = group[1]; detach(client);
    const marker = `\n// offline-${client.id}\n`;
    client.doc.getText('file:main').insert(0, marker);
    client.doc.getMap('tldraw').set(`shape:offline-${client.id}`, shape(`shape:offline-${client.id}`, 42));
    const start = performance.now(); attach(client);
    await until(() => client.synced && group.every(c => snapshot(c.doc) === snapshot(client.doc)), 'offline reconnect convergence');
    samples.reconnect.push(performance.now() - start);
  }
  report.checks.offlineReconnect = true;
  // Verify the actual persisted snapshot, rather than mistaking a live document for durability.
  for (const group of groups) {
    const end = Date.now() + 20000;
    let saved = false;
    while (!saved && Date.now() < end) {
      const raw = await redis.hget(`room:${group[0].room}:state`, 'ydoc');
      if (raw) { const doc = new Y.Doc(); Y.applyUpdate(doc, Buffer.from(raw, 'base64')); saved = snapshot(doc) === snapshot(group[0].doc); doc.destroy(); }
      if (!saved) await pause(100);
    }
    if (!saved) throw new Error('Persisted Redis snapshot did not match all edits');
  }
  report.checks.persistedSnapshot = true;
  // Fresh documents must hydrate the same state; no cached client document is reused.
  for (const group of groups) {
    const client = group[0], expected = snapshot(client.doc);
    detach(client); client.doc.destroy(); client.doc = new Y.Doc(); attach(client);
    await until(() => client.synced && snapshot(client.doc) === expected, 'fresh document reload');
  }
  report.checks.freshDocumentReload = true;
} catch (error) { errors.push(error.message); }
finally {
  for (const client of clients) { if (client.provider) detach(client); client.doc.destroy(); }
  for (const room of rooms) room.host.socket.emit('delete-room', { roomId: room.id });
  await pause(500);
  for (const client of clients) client.socket.close();
  if (redis) await redis.quit();
  for (const socket of proxySockets) socket.destroy();
  if (proxy) await new Promise(resolve => proxy.close(resolve));
  for (const [name, values] of Object.entries(samples)) {
    values.sort((a,b) => a-b);
    const percentile = p => values.length ? values[Math.ceil(values.length * p) - 1] : null;
    report.metrics[name] = { count: values.length, p50: percentile(.5), p95: percentile(.95), p99: percentile(.99), max: values.at(-1) ?? null };
  }
  report.durationSeconds = (performance.now() - began) / 1000;
  report.pass = !errors.length && ['concurrentConvergence', 'offlineReconnect', 'persistedSnapshot', 'freshDocumentReload'].every(key => report.checks[key]);
  report.latencyTargetPassed = samples.edit.length > 0 && report.metrics.edit.p95 < 500;
  await mkdir('test-results/load', { recursive: true });
  const file = process.env.LOAD_REPORT || `test-results/load/users-${users}-delay-${delay}.json`;
  await writeFile(file, JSON.stringify(report, null, 2));
  if (process.env.LOAD_SAMPLES) await writeFile(process.env.LOAD_SAMPLES, editRows.map(row => JSON.stringify(row)).join('\n') + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass || !report.latencyTargetPassed) process.exitCode = 1;
}
