// Records the title-screen intro frame by frame (the page must have ?grabar=1):
//   node --experimental-websocket grabar-intro.mjs <port> <url> <outdir> <w> <h> <times...|fps:N:from:to[,from:to]>
// DPR=1.5 in the environment gives 1920×1080 out of 1280×720. Then ffmpeg -framerate N -i f%05d.jpg …
import fs from 'node:fs';
const [port, url, out, w, h, ...spec] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const logs = [];
ws.onmessage = (event) => {
  const m = JSON.parse(event.data);
  if (m.id && pending.has(m.id)) pending.get(m.id)(m.result ?? m.error);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPCIÓN: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
};
const send = (method, params = {}) => new Promise((resolve) => { pending.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
await new Promise((r) => (ws.onopen = r));
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Network.setBypassServiceWorker', { bypass: true }); await send('Network.setCacheDisabled', { cacheDisabled: true });
const scale = Number(process.env.DPR ?? 1);
await send('Emulation.setDeviceMetricsOverride', { width: Number(w), height: Number(h), deviceScaleFactor: scale, mobile: false });
await send('Page.navigate', { url });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
for (let i = 0; i < 100; i++) { if (await evaluate('Boolean(window.__intro)')) break; await new Promise((r) => setTimeout(r, 200)); }
await evaluate('window.__intro.ready.then(() => true)');
await new Promise((r) => setTimeout(r, 800));
let times = [];
if (spec[0]?.startsWith('fps:')) {
  // fps:30:0:20,31.6:37.4 → several ranges at the same rate, one after another.
  const [, fps, ...rest] = spec[0].split(':');
  for (const range of rest.join(':').split(',')) {
    const [from, to] = range.split(':').map(Number);
    const n = Math.round((to - from) * Number(fps));
    for (let i = 0; i < n; i++) times.push(from + i / Number(fps));
  }
}
else times = spec.map(Number);
fs.mkdirSync(out, { recursive: true });
let n = 0;
const t0 = Date.now();
for (const t of times) {
  await evaluate(`window.__intro.seek(${t})`);
  await evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  await evaluate(`window.__intro.seek(${t})`);
  const r = await send('Page.captureScreenshot', { format: spec[0]?.startsWith('fps:') ? 'jpeg' : 'png', quality: 92 });
  const name = spec[0]?.startsWith('fps:') ? `f${String(n).padStart(5, '0')}.jpg` : `t${t.toFixed(2)}.png`;
  fs.writeFileSync(`${out}/${name}`, Buffer.from(r.data, 'base64'));
  n++;
  if (n % 50 === 0) console.log(`${n}/${times.length} (${((Date.now() - t0) / n).toFixed(0)} ms/fotograma)`);
}
console.log(logs.length ? logs.join('\n') : 'consola limpia');
ws.close();
