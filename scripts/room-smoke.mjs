// Verifies two users can share a room: presence, broadcast, and real code exec.
// Server must be running with DEV_MODE=true (and Piston up for the exec check).
import { io } from 'socket.io-client';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
const roomId = `smoke-${Date.now()}`;
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };
const connect = (id, name) =>
    io(URL, { transports: ['websocket'], auth: { devUser: { id, name } } });
const once = (sock, ev, ms = 5000) =>
    new Promise((res) => { sock.once(ev, res); setTimeout(() => res('__timeout__'), ms); });

const alice = connect('dev-alice', 'Alice');
const bob = connect('dev-bob', 'Bob');
await Promise.all([once(alice, 'connect'), once(bob, 'connect')]);
console.log('PASS: both clients connected');

// Alice joins first and becomes host.
alice.emit('join-room', { roomId, user: { name: 'Alice' }, config: { language: 'python', name: 'Smoke', type: 'Collab' } });
if ((await once(alice, 'room-state')) === '__timeout__') fail('Alice never received room-state');
console.log('PASS: Alice joined and got room-state');

// Bob joins; Alice should see user:joined, Bob should see both participants.
const aliceSeesBob = once(alice, 'user:joined');
bob.emit('join-room', { roomId, user: { name: 'Bob' } });
const bobState = await once(bob, 'room-state');
if (bobState === '__timeout__') fail('Bob never received room-state');
const names = (bobState.participants || []).map((p) => p.name).sort();
if (names.length !== 2 || names[0] !== 'Alice' || names[1] !== 'Bob')
    fail(`Bob's participants = ${JSON.stringify(names)}, expected [Alice, Bob]`);
console.log('PASS: Bob sees both participants:', names);

const joined = await aliceSeesBob;
if (joined === '__timeout__' || joined.name !== 'Bob') fail(`Alice did not see Bob join (got ${JSON.stringify(joined)})`);
console.log('PASS: Alice received user:joined for Bob');

// Broadcast: Alice creates a file, Bob should receive it.
const bobFile = once(bob, 'file:create');
alice.emit('file:create', { roomId, file: { id: 'f1', name: 'extra.py', type: 'file', language: 'python' }, parentId: null });
const fileEvt = await bobFile;
if (fileEvt === '__timeout__' || fileEvt.file?.id !== 'f1') fail('Bob did not receive file:create broadcast');
console.log('PASS: file:create broadcast reached Bob');

// Real execution through the server path (server → executor → Piston).
const result = await new Promise((res) => {
    alice.emit('execute-code', { roomId, language: 'python', code: 'print("room exec", 2+2)' }, res);
    setTimeout(() => res('__timeout__'), 30000);
});
if (result === '__timeout__') fail('execute-code timed out');
if (result.exitCode !== 0 || !String(result.stdout).includes('room exec 4'))
    fail(`unexpected exec result: ${JSON.stringify(result)}`);
console.log('PASS: code executed via server:', JSON.stringify(result.stdout));

// Cleanup: host deletes the room.
alice.emit('delete-room', { roomId });
await new Promise((r) => setTimeout(r, 500));
alice.close(); bob.close();
console.log('All room smoke checks passed.');
process.exit(0);
