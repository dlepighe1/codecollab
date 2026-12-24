import http from 'k6/http';
import ws from 'k6/ws';
import { check, sleep } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

const base = __ENV.BASE_URL || 'http://127.0.0.1:3101';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) {
  throw new Error('This development-auth suite only permits local targets.');
}
const mode = __ENV.MODE || 'http';
const limited = new Rate('rate_limited');
const joined = new Rate('room_join_success');
const joinTime = new Trend('room_join_ms', true);
const ackTime = new Trend('room_check_ms', true);
const acks = new Counter('room_checks');
const unexpected = new Rate('unexpected_response');
export const options = {
  scenarios: mode === 'http' ? {
    api: { executor: 'ramping-arrival-rate', exec: 'api', startRate: 1,
      timeUnit: '1s', preAllocatedVUs: 20, maxVUs: 60,
      stages: [{ target: 1, duration: '10s' }, { target: 5, duration: '20s' },
        { target: 20, duration: '20s' }, { target: 50, duration: '20s' },
        { target: 50, duration: '20s' }, { target: 0, duration: '10s' }] },
  } : {
    rooms: { executor: 'per-vu-iterations', exec: 'rooms', vus: Number(__ENV.VUS || 20),
      iterations: 1, maxDuration: '240s' },
  },
  thresholds: {
    checks: ['rate>0.99'],
    unexpected_response: ['rate<0.01'],
    ...(mode === 'http' ? { 'http_req_duration{status:200}': ['p(95)<500'],
      dropped_iterations: ['count==0'] } : {
      room_join_success: ['rate>0.99'], room_join_ms: ['p(95)<1000'],
      room_check_ms: ['p(95)<500'], room_checks: [`count>=${Number(__ENV.VUS || 20) * 10}`],
    }),
  },
};

export function setup() {
  const res = http.get(`${base}/health`);
  if (res.status !== 200 || res.json('storage') !== 'redis') throw new Error('Healthy isolated Redis server required');
  return { run: Date.now().toString(36) };
}

export function api(data) {
  const res = http.get(`${base}/api/challenges`, {
    headers: { 'X-Dev-User': `dev-k6-${data.run}-${__VU}` },
    tags: { name: 'GET /api/challenges' }, timeout: '5s',
  });
  limited.add(res.status === 429);
  unexpected.add(res.status !== 200 && res.status !== 429);
  check(res, { 'API succeeds or explicitly rate limits': r => r.status === 200 || r.status === 429,
    'successful response contains challenges': r => r.status === 429 || Array.isArray(r.json('challenges')) });
}

export function rooms(data) {
  sleep((__VU - 1) * Number(__ENV.STAGGER || 0));
  const hold = Number(__ENV.HOLD_SECONDS || 20);
  const roomId = `k6-${data.run}-${__VU}`;
  const started = Date.now();
  let admitted = false;
  let rejected = false;
  let pending = 0;
  let seq = 0;
  const res = ws.connect(`${base.replace('http', 'ws')}/socket.io/?EIO=4&transport=websocket`, {}, socket => {
    const emit = (event, payload) => socket.send(`42${JSON.stringify([event, payload])}`);
    socket.on('message', raw => {
      if (raw === '2') { socket.send('3'); return; }
      if (raw.startsWith('0')) {
        socket.send(`40${JSON.stringify({ devUser: { id: `dev-k6-${data.run}-${__VU}`, name: 'k6 user' } })}`);
      } else if (raw.startsWith('40')) {
        emit('join-room', { roomId, config: { language: 'javascript', name: 'k6 test', type: 'Collab' } });
      } else if (raw.startsWith('44')) {
        rejected = true;
        limited.add(raw.includes('rate limited'));
        unexpected.add(!raw.includes('rate limited'));
        socket.close();
      } else if (raw.startsWith('42')) {
        const event = JSON.parse(raw.slice(2));
        if (event[0] === 'join-denied') { unexpected.add(true); socket.close(); }
        if (event[0] === 'room-state' && !admitted) {
          admitted = true;
          joined.add(true);
          joinTime.add(Date.now() - started);
          unexpected.add(false);
          limited.add(false);
          socket.setInterval(() => {
            emit('user:presence-update', { roomId, activeTab: 'editor' });
            if (!pending) {
              pending = Date.now();
              socket.send(`42${++seq}${JSON.stringify(['check-room', { roomId }])}`);
            }
          }, 1000);
          socket.setTimeout(() => { emit('delete-room', { roomId }); }, hold * 1000 + 500);
          socket.setTimeout(() => socket.close(), hold * 1000 + 1000);
        }
      } else if (raw.startsWith('43') && pending) {
        const payload = JSON.parse(raw.slice(raw.indexOf('[')));
        check(payload, { 'room check confirms existing room': p => p[0] === true });
        ackTime.add(Date.now() - pending);
        acks.add(1);
        pending = 0;
      }
    });
    socket.on('error', () => unexpected.add(true));
    socket.setTimeout(() => { if (!admitted) socket.close(); }, 10000);
  });
  check(res, { 'WebSocket upgraded': r => r && r.status === 101 });
  if (!admitted) { joined.add(false); if (!rejected) unexpected.add(true); }
  sleep(0.1);
}

export function handleSummary(data) {
  const names = ['http_reqs', 'http_req_duration{status:200}', 'rate_limited',
    'unexpected_response', 'room_join_success', 'room_join_ms', 'room_check_ms', 'room_checks'];
  const lines = names.filter(name => data.metrics[name]).map(name =>
    `${name}: ${JSON.stringify(data.metrics[name].values)}`);
  return { [__ENV.SUMMARY || 'test-results/k6/summary.json']: JSON.stringify(data, null, 2),
    stdout: `${lines.join('\n')}\n` };
}
