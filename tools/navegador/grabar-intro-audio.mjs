// Records the sound of the title-screen intro (music + effects) as the game plays it (page with ?grabar=1;
// Chrome started with --autoplay-policy=no-user-gesture-required):
//   node --experimental-websocket grabar-intro-audio.mjs <port> <url> <out.webm> <seconds>
// `lead` is roughly where intro t=0 falls in the file; the exact spot is the logo stab at t=0.62.
import fs from 'node:fs';
const [port, url, out, seconds] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const logs = [];
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) pending.get(m.id)(m.result ?? m.error);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPCIÓN: ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)); };
const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
await new Promise((r) => (ws.onopen = r));
await send('Page.enable'); await send('Runtime.enable'); await send('Network.setBypassServiceWorker', { bypass: true });
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) console.log('error:', JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
for (let i = 0; i < 100; i++) { if (await ev('Boolean(window.__intro)')) break; await new Promise((r) => setTimeout(r, 200)); }
await ev('window.__intro.ready.then(() => true)');
const result = await ev(`window.__intro.recordAudio(${seconds})`);
fs.writeFileSync(out, Buffer.from(result.data, 'base64'));
console.log('lead', result.lead, 'bytes', fs.statSync(out).size);
console.log(logs.length ? logs.join('\n') : 'consola limpia');
ws.close();
