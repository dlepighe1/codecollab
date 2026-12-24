// Verifies room lifecycle + presence end to end against a live server:
// two-client presence/broadcast, palette-slot colors, join notifications,
// the {roomId,fileId} execute-code contract (success + not-runnable), and
// the join-approval (request/approve/deny) flow.
// Server must be running with DEV_MODE=true (EXECUTOR=mock or piston up for
// the exec check — the stdout assertion tolerates either).
import { io } from 'socket.io-client';

const URL = process.env.SOCKET_URL || 'http://localhost:3001';
const HTTP = process.env.SERVER_URL || URL;
const roomId = `smoke-${Date.now()}`;
const fail = (msg) => { console.error('FAIL:', msg); process.exit(1); };
const connect = (id, name) =>
    io(URL, { transports: ['websocket'], auth: { devUser: { id, name } } });
// waitFor(socket, event, timeout): resolves with the event payload, or the
// '__timeout__' sentinel if it never fires — callers check for the sentinel
// and fail() with context, keeping assertions robust to event timing.
const waitFor = (sock, ev, ms = 5000) =>
    new Promise((res) => { sock.once(ev, res); setTimeout(() => res('__timeout__'), ms); });
const once = waitFor; // alias kept for readability at call sites below

const alice = connect('dev-alice', 'Alice');
const bob = connect('dev-bob', 'Bob');
await Promise.all([once(alice, 'connect'), once(bob, 'connect')]);
console.log('PASS: both clients connected');

// Alice joins first and becomes host.
alice.emit('join-room', { roomId, user: { name: 'Alice' }, config: { language: 'python', name: 'Smoke', type: 'Collab' } });
const aliceRoomState = await once(alice, 'room-state');
if (aliceRoomState === '__timeout__') fail('Alice never received room-state');
console.log('PASS: Alice joined and got room-state');

// Bob joins; Alice should see user:joined + join-notification (notifyOnJoin
// defaults true), Bob should see both participants.
const aliceSeesBob = once(alice, 'user:joined');
const aliceNotified = once(alice, 'join-notification');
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

// COLORS: host gets palette.hostColor (#3b82f6 default), first non-host
// joiner gets palette slot 0 (#ef4444 default). Cross-checked from both the
// room-state participant list and the user:joined broadcast.
const aliceSelf = (aliceRoomState.participants || []).find((p) => p.name === 'Alice');
if (!aliceSelf || aliceSelf.color !== '#3b82f6')
    fail(`Alice's color = ${aliceSelf?.color}, expected #3b82f6 (host default)`);
const bobSelf = (bobState.participants || []).find((p) => p.name === 'Bob');
if (!bobSelf || bobSelf.color !== '#ef4444')
    fail(`Bob's color = ${bobSelf?.color}, expected #ef4444 (slot 0 default)`);
if (joined.color !== '#ef4444')
    fail(`Alice's user:joined view of Bob has color ${joined.color}, expected #ef4444`);
console.log('PASS: colors match host palette (Alice #3b82f6 host, Bob #ef4444 slot 0)');

// JOIN NOTIFICATION: host is told when someone joins (notifyOnJoin: true by default).
const notification = await aliceNotified;
if (notification === '__timeout__' || notification.userName !== 'Bob')
    fail(`Alice did not receive join-notification for Bob (got ${JSON.stringify(notification)})`);
console.log('PASS: Alice received join-notification for Bob');

// Broadcast: Alice creates a file, Bob should receive it.
const bobFile = once(bob, 'file:create');
alice.emit('file:create', { roomId, file: { id: 'f1', name: 'extra.py', type: 'file', language: 'python' }, parentId: null });
const fileEvt = await bobFile;
if (fileEvt === '__timeout__' || fileEvt.file?.id !== 'f1') fail('Bob did not receive file:create broadcast');
console.log('PASS: file:create broadcast reached Bob');

// EXEC (new {roomId,fileId} contract): the server resolves language/content
// itself from the room's seeded main file. Tolerant of both mock and real
// (Piston) executors — both output "Hello CodeCollab!" (mock also prefixes "[Mock]").
const execAck = await new Promise((res) => {
    alice.emit('execute-code', { roomId, fileId: 'main' }, res);
    setTimeout(() => res('__timeout__'), 30000);
});
if (execAck === '__timeout__') fail('execute-code timed out');
if (execAck.kind !== 'success') fail(`expected kind 'success', got ${JSON.stringify(execAck)}`);
const stdout = String(execAck.stdout || '');
if (!stdout.includes('Hello CodeCollab!') && !stdout.includes('[Mock]'))
    fail(`unexpected stdout for main file: ${JSON.stringify(stdout)}`);
console.log('PASS: code executed via server (fileId contract):', JSON.stringify(stdout));

// NOT-RUNNABLE: a file whose extension doesn't match the room language (python)
// is rejected before it ever reaches the executor.
const notesFile = { id: 'notesmd', name: 'notes.md', type: 'file' };
const bobSeesNotes = once(bob, 'file:create');
alice.emit('file:create', { roomId, file: notesFile, parentId: null });
if ((await bobSeesNotes) === '__timeout__') fail('Bob did not receive notes.md file:create broadcast');
// The tree mutation (withTree) persists asynchronously after the broadcast fires;
// give it a moment so execute-code's findNode lookup sees the new file.
await new Promise((r) => setTimeout(r, 250));
const notRunnableAck = await new Promise((res) => {
    alice.emit('execute-code', { roomId, fileId: 'notesmd' }, res);
    setTimeout(() => res('__timeout__'), 10000);
});
if (notRunnableAck === '__timeout__') fail('execute-code on notes.md timed out');
if (notRunnableAck.kind !== 'not-runnable') fail(`expected kind 'not-runnable', got ${JSON.stringify(notRunnableAck)}`);
console.log('PASS: notes.md correctly rejected as not-runnable:', notRunnableAck.stderr);

// Cleanup default room.
alice.emit('delete-room', { roomId });
await new Promise((r) => setTimeout(r, 500));
alice.close(); bob.close();

// APPROVAL FLOW: uses a DISTINCT host identity (dev-alice-approval) rather
// than reusing 'dev-alice' above. Rationale: the approval test flips
// privacy.requireJoinApproval=true via a real settings PUT, and that setting
// is read fresh from ProfileRepo every time a room is created/joined. If we
// reused 'dev-alice' and this script runs against a persistent store
// (REDIS_URL set), a stale requireJoinApproval=true from a prior run would
// make Bob's plain join above go through the approval path too, breaking the
// colors/notification assertions depending on run order. A separate host id
// isolates the approval test completely — no PUT-back/reset needed, and the
// two suites are safe to run in any order or repeatedly.
const approvalHostId = 'dev-alice-approval';
const approvalHeaders = { 'X-Dev-User': approvalHostId, 'X-Dev-Plan': 'free', 'Content-Type': 'application/json' };

const curSettings = await (await fetch(`${HTTP}/api/settings`, { headers: approvalHeaders })).json();
curSettings.privacy.requireJoinApproval = true;
const putRes = await fetch(`${HTTP}/api/settings`, { method: 'PUT', headers: approvalHeaders, body: JSON.stringify(curSettings) });
if (putRes.status !== 204) fail(`approval-host settings PUT expected 204, got ${putRes.status}`);
console.log('PASS: approval-host settings updated (requireJoinApproval=true)');

const alice2 = connect(approvalHostId, 'Alice2');
const carol = connect('dev-carol', 'Carol');
const dave = connect('dev-dave', 'Dave');
await Promise.all([once(alice2, 'connect'), once(carol, 'connect'), once(dave, 'connect')]);

const approvalRoomId = `smoke-approval-${Date.now()}`;
alice2.emit('join-room', { roomId: approvalRoomId, user: { name: 'Alice2' }, config: { language: 'python', name: 'Approval', type: 'Collab' } });
if ((await once(alice2, 'room-state')) === '__timeout__') fail('Alice2 never received room-state creating the approval room');
console.log('PASS: Alice2 created the approval-gated room');

// APPROVE case: Carol requests, Alice2 approves.
const carolPending = once(carol, 'join-pending');
const aliceRequestForCarol = once(alice2, 'join-request');
carol.emit('join-room', { roomId: approvalRoomId, user: { name: 'Carol' } });
if ((await carolPending) === '__timeout__') fail('Carol never received join-pending');
console.log('PASS: Carol received join-pending');
const reqCarol = await aliceRequestForCarol;
if (reqCarol === '__timeout__' || reqCarol.userId !== 'dev-carol')
    fail(`Alice2 did not receive join-request for Carol (got ${JSON.stringify(reqCarol)})`);
console.log('PASS: Alice2 received join-request for Carol');

// Register BOTH listeners before triggering the approve: the server emits
// room-state (inside admitForSocket) before join-approved, so registering
// room-state's listener only after awaiting join-approved would miss it.
const carolApproved = once(carol, 'join-approved');
const carolRoomStatePromise = once(carol, 'room-state');
alice2.emit('join-approve', { roomId: approvalRoomId, targetUserId: 'dev-carol' });
if ((await carolApproved) === '__timeout__') fail('Carol never received join-approved');
console.log('PASS: Carol received join-approved');
const carolRoomState = await carolRoomStatePromise;
if (carolRoomState === '__timeout__') fail('Carol never received room-state after approval');
console.log('PASS: Carol received room-state after approval');

// DENY case: Dave requests, Alice2 denies.
const davePending = once(dave, 'join-pending');
const aliceRequestForDave = once(alice2, 'join-request');
dave.emit('join-room', { roomId: approvalRoomId, user: { name: 'Dave' } });
if ((await davePending) === '__timeout__') fail('Dave never received join-pending');
const reqDave = await aliceRequestForDave;
if (reqDave === '__timeout__' || reqDave.userId !== 'dev-dave')
    fail(`Alice2 did not receive join-request for Dave (got ${JSON.stringify(reqDave)})`);
console.log('PASS: Alice2 received join-request for Dave');

const daveDenied = once(dave, 'join-denied');
alice2.emit('join-deny', { roomId: approvalRoomId, targetUserId: 'dev-dave' });
if ((await daveDenied) === '__timeout__') fail('Dave never received join-denied');
console.log('PASS: Dave received join-denied');

// Cleanup approval room.
alice2.emit('delete-room', { roomId: approvalRoomId });
await new Promise((r) => setTimeout(r, 500));
alice2.close(); carol.close(); dave.close();

// CAPACITY: a room is hard-capped at 4 (host + 3). A 5th joiner is turned away
// with join-denied. Fresh default-settings host (requireJoinApproval defaults
// false, so these are direct joins), unique roomId per run.
const capHostId = 'dev-cap-host';
const capRoomId = `smoke-cap-${Date.now()}`;
const capHost = connect(capHostId, 'CapHost');
const capJoiners = ['CapA', 'CapB', 'CapC', 'CapD'].map((n, i) => connect(`dev-cap-${i}`, n));
await Promise.all([once(capHost, 'connect'), ...capJoiners.map((c) => once(c, 'connect'))]);

capHost.emit('join-room', { roomId: capRoomId, user: { name: 'CapHost' }, config: { language: 'python', name: 'Cap', type: 'Collab' } });
if ((await once(capHost, 'room-state')) === '__timeout__') fail('CapHost never received room-state');

// Fill to 4 total: host + 3 joiners must all be admitted (get room-state).
for (let i = 0; i < 3; i++) {
    capJoiners[i].emit('join-room', { roomId: capRoomId, user: { name: `Cap${i}` } });
    if ((await once(capJoiners[i], 'room-state')) === '__timeout__')
        fail(`capacity joiner ${i} never received room-state (should fit within the cap of 4)`);
}
console.log('PASS: room filled to 4 (host + 3)');

// The 5th joiner must be rejected with join-denied and NOT receive room-state.
const fifthDenied = once(capJoiners[3], 'join-denied');
const fifthState = once(capJoiners[3], 'room-state', 2000);
capJoiners[3].emit('join-room', { roomId: capRoomId, user: { name: 'Cap3' } });
const denied = await fifthDenied;
if (denied === '__timeout__') fail('5th joiner was not rejected — room cap not enforced');
if (!/full/i.test(denied.reason || '')) fail(`5th joiner denied but reason unexpected: ${JSON.stringify(denied.reason)}`);
if ((await fifthState) !== '__timeout__') fail('5th joiner received room-state — should have been capped out');
console.log('PASS: 5th joiner rejected as room-full:', denied.reason);

capHost.emit('delete-room', { roomId: capRoomId });
await new Promise((r) => setTimeout(r, 500));
capHost.close(); capJoiners.forEach((c) => c.close());

console.log('All room smoke checks passed.');
process.exit(0);
