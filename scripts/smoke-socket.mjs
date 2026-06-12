// Verifies the auth gate: unauthenticated sockets rejected, dev sockets accepted.
// Usage: server must be running with DEV_MODE=true.
import { io } from 'socket.io-client';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };

// 1. No credentials → rejected
const anon = io(URL, { transports: ['websocket'] });
const anonResult = await new Promise((resolve) => {
    anon.on('connect', () => resolve('connected'));
    anon.on('connect_error', (err) => resolve(err.message));
    setTimeout(() => resolve('timeout'), 5000);
});
anon.close();
if (anonResult !== 'unauthorized') fail(`anonymous socket got "${anonResult}", expected "unauthorized"`);
console.log('PASS: anonymous connection rejected');

// 2. Dev credentials → accepted (DEV_MODE=true)
const dev = io(URL, { transports: ['websocket'], auth: { devUser: { id: 'dev-smoke', name: 'Smoke' } } });
const devResult = await new Promise((resolve) => {
    dev.on('connect', () => resolve('connected'));
    dev.on('connect_error', (err) => resolve(err.message));
    setTimeout(() => resolve('timeout'), 5000);
});
if (devResult !== 'connected') { dev.close(); fail(`dev socket got "${devResult}", expected "connected"`); }
console.log('PASS: dev-mode connection accepted');

// 3. Non-host delete-room must not end the session
dev.emit('join-room', { roomId: 'smoke-room', user: { name: 'Smoke' }, config: { language: 'javascript', name: 'Smoke', type: 'Collab' } });
await new Promise((r) => setTimeout(r, 500));

const attacker = io(URL, { transports: ['websocket'], auth: { devUser: { id: 'dev-attacker', name: 'Attacker' } } });
await new Promise((resolve) => { attacker.on('connect', resolve); setTimeout(resolve, 3000); });
let sessionEnded = false;
dev.on('session-ended', () => { sessionEnded = true; });
attacker.emit('delete-room', { roomId: 'smoke-room' });
await new Promise((r) => setTimeout(r, 1000));
if (sessionEnded) fail('non-host delete-room ended the session');
console.log('PASS: non-host delete-room had no effect');

dev.close(); attacker.close();
console.log('All smoke checks passed.');
process.exit(0);
