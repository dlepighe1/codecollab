// Smoke: dev-mode profile API end-to-end against a running server.
// Prereq: DEV_MODE=true npm run server   (any store; Supabase optional)
const BASE = process.env.SERVER_URL || 'http://localhost:3001';
const H = { 'X-Dev-User': 'dev-smoke', 'X-Dev-Plan': 'free', 'Content-Type': 'application/json' };
const fail = (msg) => { console.error(`✗ ${msg}`); process.exit(1); };

const noAuth = await fetch(`${BASE}/api/profile`);
if (noAuth.status !== 401) fail(`expected 401 unauthenticated, got ${noAuth.status}`);

const prof = await (await fetch(`${BASE}/api/profile`, { headers: H })).json();
if (prof.profile?.userId !== 'dev-smoke') fail('profile.userId mismatch');
if (prof.entitlements?.aiCompletions !== false) fail('free plan should not have aiCompletions');

const proProf = await (await fetch(`${BASE}/api/profile`, { headers: { ...H, 'X-Dev-Plan': 'pro' } })).json();
if (proProf.entitlements?.aiCompletions !== true) fail('pro plan should have aiCompletions');

const settings = await (await fetch(`${BASE}/api/settings`, { headers: H })).json();
settings.privacy.requireJoinApproval = true;
const put = await fetch(`${BASE}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify(settings) });
if (put.status !== 204) fail(`PUT settings expected 204, got ${put.status}`);
const round = await (await fetch(`${BASE}/api/settings`, { headers: H })).json();
if (round.privacy.requireJoinApproval !== true) fail('settings did not round-trip');

const badPut = await fetch(`${BASE}/api/settings`, { method: 'PUT', headers: H, body: JSON.stringify({ nonsense: 1 }) });
if (badPut.status !== 400) fail(`PUT invalid settings expected 400, got ${badPut.status}`);

const usage = await (await fetch(`${BASE}/api/usage?days=7`, { headers: H })).json();
if (!Array.isArray(usage)) fail('usage not an array');

console.log('✓ profile smoke passed (401 gate, plan entitlements, settings round-trip, 400 validation, usage window)');
process.exit(0);
