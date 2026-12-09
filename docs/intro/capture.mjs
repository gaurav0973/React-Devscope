// Screenshots of the REAL DevScope viewer (served by `devscope serve` on :7799), one per step of the
// film. Events are posted to /ingest exactly as the app clients send them.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'shots');
const VIEW = 'http://localhost:7799';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 1280, H = 860;
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
let t = Date.now() - 60000;
const ts = (d = 400) => (t += d);
const post = ev => fetch(VIEW.replace('localhost', '127.0.0.1') + '/ingest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) });
const clear = () => fetch(VIEW + '/clear', { method: 'POST', headers: { 'x-viewer': '1' } });
let n = 0;
const api = (screen, method, url, status, ms, reqBody, resBody, extra = {}) =>
  post({ type: 'api', id: 'r' + ++n, ts: ts(), ms, screen, method, url, status, reqHeaders: { accept: 'application/json', ...(reqBody ? { 'content-type': 'application/json' } : {}) }, reqBody, resBody, ...extra });
const screen = name => post({ type: 'screen', name, ts: ts(200) });

// ---- chrome over CDP ----
const prof = path.join(OUT, '..', 'chrome-prof');
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9339', `--user-data-dir=${prof}`, `--window-size=${W},${H}`, '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'], { stdio: 'ignore' });
let wsUrl;
for (let i = 0; i < 40 && !wsUrl; i++) {
  await sleep(250);
  try {
    const list = await (await fetch('http://127.0.0.1:9339/json/list')).json();
    wsUrl = list.find(p => p.type === 'page')?.webSocketDebuggerUrl;
  } catch {}
}
const ws = new WebSocket(wsUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } });
const cdp = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const js = async expr => (await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1.5, mobile: false });
await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await clear();
await cdp('Page.navigate', { url: VIEW });
await sleep(1500);

async function shot(name) {
  await sleep(700); // let the viewer's own row animations finish
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64'));
  console.log('shot', name);
}
const rects = {};
const clickRow = async (text, key) => { rects[key] = await js(`(() => { const r = [...document.querySelectorAll('#list .row')].find(r => r.textContent.includes(${JSON.stringify(text)})); if (!r) return null; const b = r.getBoundingClientRect(); r.click(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`); };

const PRODUCTS = JSON.stringify({ items: [{ id: 41, name: 'Ceramic mug', price: 450 }, { id: 42, name: 'Pour-over kettle', price: 1890 }], next: null });

{ // the real logo, sharp, for the end card
  const b = await js("(() => { const r = document.querySelector('.brand .logo').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; })()");
  const r = await cdp('Page.captureScreenshot', { format: 'png', clip: { ...b, scale: 4 } });
  fs.writeFileSync(path.join(OUT, 'logo.png'), Buffer.from(r.result.data, 'base64'));
}
// ---- 1. React Native app (no Origin header, like the RN client) ----
await shot('rn0');
await screen('Home');
await api('Home', 'GET', 'https://api.shopkart.dev/v1/me', 200, 88, null, JSON.stringify({ id: 'u_19', name: 'Asha' }));
await api('Home', 'GET', 'https://api.shopkart.dev/v1/products?page=1', 200, 142, null, PRODUCTS);
await shot('rn1');
await screen('Orders');
await api('Orders', 'GET', 'https://api.shopkart.dev/v1/orders?status=open', 200, 196, null, JSON.stringify({ orders: [{ id: 'o_771', total: 2960, status: 'shipped' }] }));
await shot('rn2');
await clickRow('/v1/orders', 'rn');
await shot('rn3');

// ---- 2. React web (Vite) ----
await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await sleep(300);
await screen('/settings');
await api('/settings', 'GET', 'http://localhost:5173/api/profile', 200, 54, null, JSON.stringify({ name: 'Asha', email: 'asha@example' }));
await shot('web1');
await api('/settings', 'PUT', 'http://localhost:5173/api/profile', 422, 71, JSON.stringify({ name: 'Asha', email: 'asha@example' }), JSON.stringify({ error: 'email is not valid', field: 'email' }));
await shot('web2');
await clickRow('PUT', 'web');
await shot('web3');

// ---- 3. Next.js ----
await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await sleep(300);
await screen('/');
await api('/', 'GET', 'http://localhost:3000/api/cart', 200, 38, null, JSON.stringify({ items: 3, total: 2960 }));
await screen('/checkout');
await api('/checkout', 'GET', 'http://localhost:3000/api/shipping?pin=411045', 200, 112, null, JSON.stringify({ days: 2, fee: 0 }));
await shot('next1');
await api('/checkout', 'POST', 'http://localhost:3000/api/checkout', 500, 233, JSON.stringify({ cartId: 'c_88', pay: 'card' }), JSON.stringify({ error: 'PAYMENT_KEY is not set' }));
await shot('next2');
await clickRow('/api/checkout', 'next');
await shot('next3');

fs.writeFileSync(path.join(OUT, 'rects.json'), JSON.stringify({ scale: 1.5, rects }, null, 1));
console.log(rects);
ws.close(); chrome.kill();
