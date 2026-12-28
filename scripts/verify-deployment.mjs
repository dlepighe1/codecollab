// Read-only acceptance for a deployed release; never sends user code or credentials.
const option = name => process.argv.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const local = process.argv.includes('--allow-local');
function endpoint(name) {
    const value = option(name);
    if (!value) throw new Error(`Provide --${name}=https://...`);
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error(`${name} must be an origin without credentials`);
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) throw new Error('HTTPS is required; --allow-local permits loopback tests only');
    return url.origin;
}
async function get(url) { return fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' }); }
const frontend = endpoint('frontend');
const backend = endpoint('backend');
const root = await get(frontend);
if (!root.ok || !root.headers.get('content-type')?.includes('text/html')) throw new Error('Frontend HTML failed');
const html = await root.text();
const paths = [...html.matchAll(/(?:src|href)=["']([^"']+\.(?:js|css))["']/g)].map(match => match[1]);
if (!paths.some(path => path.endsWith('.js')) || !paths.some(path => path.endsWith('.css'))) throw new Error('Frontend is missing JS/CSS asset references');
for (const path of paths) {
    const asset = new URL(path, frontend);
    if (asset.origin !== frontend) continue;
    const response = await get(asset);
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !(path.endsWith('.css') ? type.includes('text/css') : /javascript/.test(type))) throw new Error(`Asset failed: ${asset.pathname}`);
}
const readiness = await get(`${backend}/ready`);
const status = await readiness.json();
if (!readiness.ok || !status.ok) throw new Error('Backend is not ready; inspect /ready dependencies');
if (!local && (status.dependencies?.store?.detail !== 'redis' || status.deployment?.authentication !== 'clerk' || status.capabilities?.execution === 'mock')) throw new Error('Release is using development authentication, ephemeral storage, or mock execution');
if (option('expect-release') && status.deployment?.release !== option('expect-release')) throw new Error('Wrong backend release');
if (option('expect-execution') && status.capabilities?.execution !== option('expect-execution')) throw new Error('Wrong execution capability');
for (const path of ['/api/profile', '/api/challenges']) {
    if ((await get(backend + path)).status !== 401) throw new Error(`Anonymous access was not rejected at ${path}`);
}
console.log(JSON.stringify({ result: 'PASS', frontendAssets: paths.length, release: status.deployment?.release, capabilities: status.capabilities, scope: local ? 'local diagnostic; not production acceptance' : 'deployed artifact and anonymous authorization checks' }, null, 2));
console.log('Next: sign in with two real accounts and run the showcase acceptance checklist.');
