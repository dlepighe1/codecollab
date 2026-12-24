import { writeFile } from 'node:fs/promises';
import WebSocket from 'ws';

const [url, output, widthArg = '1440', heightArg = '1000', portArg = '9223', themeArg, hashArg] = process.argv.slice(2);
if (!url || !output) {
  throw new Error('Usage: node scripts/capture-page.mjs <url> <output.png> [width] [height] [debug-port]');
}

const width = Number(widthArg);
const height = Number(heightArg);
const port = Number(portArg);
const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' }).then((response) => response.json());
const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let id = 0;

const send = (method, params = {}) => new Promise((resolve, reject) => {
  const messageId = ++id;
  pending.set(messageId, { resolve, reject });
  socket.send(JSON.stringify({ id: messageId, method, params }));
});

socket.on('message', (raw) => {
  const message = JSON.parse(raw.toString());
  if (!message.id || !pending.has(message.id)) return;
  const waiter = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) waiter.reject(new Error(message.error.message));
  else waiter.resolve(message.result);
});

await new Promise((resolve, reject) => {
  socket.once('open', resolve);
  socket.once('error', reject);
});

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', {
  width,
  height,
  deviceScaleFactor: 1,
  mobile: width < 600,
  screenWidth: width,
  screenHeight: height,
});
const devTheme = themeArg || process.env.CODECOLLAB_CAPTURE_THEME;
if (devTheme === 'Light' || devTheme === 'Dark') {
  const user = {
    id: 'dev-visual-review',
    name: 'Alex Morgan',
    username: 'alex',
    email: 'alex@codecollab.dev',
    avatar: '',
    tier: 'Pro',
    dashboardTheme: devTheme,
  };
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.setItem('codecollab_auth', ${JSON.stringify(JSON.stringify(user))});`,
  });
} else {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `localStorage.removeItem('codecollab_auth');`,
  });
}
await send('Page.navigate', { url });
const hashAfterAuth = hashArg || process.env.CODECOLLAB_CAPTURE_HASH_AFTER_AUTH;
if (hashAfterAuth) {
  await new Promise((resolve) => setTimeout(resolve, 800));
  const nextHash = JSON.stringify(hashAfterAuth);
  await send('Runtime.evaluate', { expression: `window.location.hash = ${nextHash}` });
}
await new Promise((resolve) => setTimeout(resolve, Number(process.env.CODECOLLAB_CAPTURE_DELAY || 2400)));
if (process.env.CODECOLLAB_CAPTURE_CLICK_LABELS) {
  for (const value of process.env.CODECOLLAB_CAPTURE_CLICK_LABELS.split('|')) {
    const label = JSON.stringify(value);
    await send('Runtime.evaluate', {
      expression: `document.querySelector('[aria-label=${label}]')?.click()`,
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  await new Promise((resolve) => setTimeout(resolve, Number(process.env.CODECOLLAB_CAPTURE_POST_CLICK_DELAY || 1200)));
}
if (process.env.CODECOLLAB_CAPTURE_SCROLL_ID) {
  const targetId = JSON.stringify(process.env.CODECOLLAB_CAPTURE_SCROLL_ID);
  await send('Runtime.evaluate', {
    expression: `document.getElementById(${targetId})?.scrollIntoView({ block: 'start' })`,
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}
const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
await writeFile(output, Buffer.from(data, 'base64'));
const pageState = await send('Runtime.evaluate', { expression: `JSON.stringify({ url: location.href, title: document.title, text: document.body?.innerText?.slice(0, 500), html: document.body?.innerHTML?.slice(0, 300) })`, returnByValue: true });
console.log(pageState.result?.value || '{}');
await send('Page.close');
socket.close();
