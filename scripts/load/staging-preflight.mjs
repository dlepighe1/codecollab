import tls from 'node:tls';
import { performance } from 'node:perf_hooks';
import { mkdir, writeFile } from 'node:fs/promises';

const api = new URL(process.env.STAGING_API_URL || '');
const frontend = new URL(process.env.STAGING_FRONTEND_URL || '');
for (const url of [api, frontend]) {
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Provide explicit HTTPS origins, without credentials, paths or query parameters');
  }
}
const report = { date: new Date().toISOString(), checks: [], pass: true };
async function record(name, action) {
  try { report.checks.push({ name, ok: true, ...(await action()) }); }
  catch (error) { report.checks.push({ name, ok: false, error: error.message }); report.pass = false; }
}
async function get(url) {
  const start = performance.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { response, ms: performance.now() - start };
}
for (const [label, origin] of [['backend', api], ['frontend', frontend]]) {
  await record(`${label} verified TLS`, () => new Promise((resolve, reject) => {
    const start = performance.now();
    const socket = tls.connect({ host: origin.hostname, port: Number(origin.port || 443), servername: origin.hostname,
      rejectUnauthorized: true, minVersion: 'TLSv1.2' }, () => {
      const certificate = socket.getPeerCertificate();
      resolve({ handshakeMs: performance.now() - start, protocol: socket.getProtocol(), expires: certificate.valid_to });
      socket.end();
    });
    socket.setTimeout(15000, () => socket.destroy(new Error('TLS timeout')));
    socket.once('error', reject);
  }));
}
for (const path of ['/live', '/health', '/ready']) await record(path, async () => {
  const { response, ms } = await get(new URL(path, api));
  const data = await response.json();
  if (!data.ok) throw new Error('Service reports unavailable');
  if (path === '/health' && data.storage !== 'redis') throw new Error('Persistent Redis is not active');
  if (path === '/ready' && data.deployment?.authentication !== 'clerk') throw new Error('Real Clerk authentication is required');
  return { ms, ...(path === '/ready' ? { capabilities: data.capabilities } : {}) };
});
await record('frontend and asset delivery', async () => {
  const { response, ms } = await get(frontend);
  const html = await response.text();
  const script = html.match(/<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/i)?.[1];
  const css = html.match(/<link[^>]+href=["']([^"']+\.css(?:\?[^"']*)?)["']/i)?.[1];
  if (!script || !css) throw new Error('Expected bundled JavaScript and CSS assets');
  for (const path of [script, css]) {
    const url = new URL(path, frontend);
    if (url.origin !== frontend.origin) throw new Error('Unexpected external asset origin');
    const asset = await get(url);
    await asset.response.arrayBuffer();
  }
  return { ms };
});
await mkdir('test-results/load', { recursive: true });
await writeFile('test-results/load/staging-preflight.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.pass) process.exitCode = 1;
