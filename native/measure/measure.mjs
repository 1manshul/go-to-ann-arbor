// Frame times of the game in headless Chrome, with V8's JIT or without it (--jitless: Ignition, the interpreter, only).
// Usage: node measure.mjs <jit|jitless> <full|xbox> [seconds per phase] > result.json
// Starts its own static server and its own Chrome (muted, its own profile); never touches Lamp's dev server.
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const [mode = 'jit', tier = 'full', secs = '30'] = process.argv.slice(2);
const PHASE = Number(secs) * 1000;
const base = 47800 + (mode === 'jitless' ? 10 : 0) + (tier === 'xbox' ? 20 : 0);
const webPort = base + 1, cdpPort = base + 2;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const note = (...a) => console.error(`[${mode}/${tier}]`, ...a);

const server = spawn(process.execPath, [join(HERE, 'serve.mjs'), String(webPort), tier === 'xbox' ? 'xbox' : ''], { stdio: 'ignore' });
const profile = mkdtempSync(join(process.env.MEASURE_TMP || tmpdir(), 'aa-measure-'));
const flags = ['--headless=new', '--mute-audio', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profile}`, '--window-size=1920,1080',
  '--no-first-run', '--no-default-browser-check', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist',
  '--disable-gpu-vsync', '--disable-frame-rate-limit', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--autoplay-policy=no-user-gesture-required', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'];
if (mode === 'jitless') flags.push('--js-flags=--jitless');
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [...flags, 'about:blank'], { stdio: 'ignore' });
const done = () => { try { chrome.kill('SIGKILL'); } catch {} try { server.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
process.on('exit', done); process.on('SIGINT', () => process.exit(1));

let target;
for (let i = 0; i < 100 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find(t => t.type === 'page'); } catch {}
}
if (!target) { note('Chrome never answered'); process.exit(1); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let seq = 0; const waiting = new Map(); const logs = [];
ws.addEventListener('message', (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id) { waiting.get(msg.id)?.(msg); waiting.delete(msg.id); return; }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const line = msg.params.args.map(a => a.value ?? a.description ?? '').join(' ');
    logs.push(line);
    if (/\[frame\]|Error|rror:/.test(line)) note(line.slice(0, 400));
  } else if (msg.method === 'Runtime.exceptionThrown') note('exception', msg.params.exceptionDetails?.exception?.description?.slice(0, 300));
});
const cdp = (method, params = {}) => new Promise(r => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
await cdp('Runtime.enable'); await cdp('Page.enable');
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }); await cdp('Page.bringToFront');
if (tier === 'xbox') await cdp('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox Series X) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0' });
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__ft = { deltas: [], long: [], last: 0, on: false };
  (function tick(t) { const f = window.__ft; if (f.on && f.last) f.deltas.push(t - f.last); f.last = t; requestAnimationFrame(tick); })(0);
` });
if (process.env.MEASURE_INJECT) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: readFileSync(process.env.MEASURE_INJECT, 'utf8') }); // a probe of one's own, before the game's code
const t0 = Date.now();
await cdp('Page.navigate', { url: `http://127.0.0.1:${webPort}/index.html${tier === 'full' ? '?tier=full' : ''}` });

// Loaded: the overlay gone and frames coming
let loaded = false;
for (let i = 0; i < 1200 && !loaded; i++) {
  await sleep(1000);
  loaded = await evaluate(`(() => { const o = document.getElementById('loading-overlay'); return !!window.cityCodeLoaded && (!o || getComputedStyle(o).display === 'none' || getComputedStyle(o).opacity === '0' || o.hidden); })()`);
  if (i % 15 === 14) note(`still loading after ${i + 1} s: ${await evaluate(`document.getElementById('loading-status')?.textContent`)}`);
}
const loadSeconds = (Date.now() - t0) / 1000;
note(`loaded in ${loadSeconds.toFixed(1)} s`);
const info = await evaluate(`(() => { const c = document.querySelector('canvas'); const gl = document.createElement('canvas').getContext('webgl2'); const d = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return { canvas: c && [c.width, c.height], gpu: d && gl.getParameter(d.UNMASKED_RENDERER_WEBGL), ua: navigator.userAgent, wasm: typeof WebAssembly }; })()`);
note(JSON.stringify(info));

const key = (type, code, k, vk) => cdp('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const tap = async (code, k, vk) => { await key('keyDown', code, k, vk); await sleep(80); await key('keyUp', code, k, vk); };
const stats = (d) => {
  if (!d.length) return null;
  const s = [...d].sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  return { frames: d.length, meanMs: +mean.toFixed(2), medianMs: +q(0.5).toFixed(2), p95Ms: +q(0.95).toFixed(2), p99Ms: +q(0.99).toFixed(2), maxMs: +s.at(-1).toFixed(1), fps: +(1000 / mean).toFixed(1) };
};
const phase = async (name, before, held) => {
  await cdp('Page.bringToFront');
  await before();
  await sleep(mode === 'jitless' ? 12000 : 5000);          // the travel itself, and what it builds on arriving
  for (const h of held) await key('keyDown', ...h);
  await sleep(3000);
  const mark = logs.length;
  await evaluate(`(window.__ft.deltas.length = 0, window.__ft.on = true)`);
  // MEASURE_PROFILE=<dir>: a CPU profile of each phase's first 6 s (V8's sampling profiler, 100 µs), saved as .cpuprofile
  const profiling = process.env.MEASURE_PROFILE && (await cdp('Profiler.enable'), await cdp('Profiler.setSamplingInterval', { interval: 100 }), await cdp('Profiler.start'), true);
  if (profiling) { await sleep(6000); const p = await cdp('Profiler.stop'); writeFileSync(join(process.env.MEASURE_PROFILE, `${mode}-${tier}-${name.split(' ')[0]}.cpuprofile`), JSON.stringify(p.result.profile)); await sleep(Math.max(0, PHASE - 6000)); }
  else await sleep(PHASE);
  const deltas = (await evaluate(`(window.__ft.on = false, window.__ft.deltas)`)) || [];
  if (!deltas.length) note('no frames', JSON.stringify(await evaluate(`({ ft: typeof window.__ft, last: window.__ft && window.__ft.last, now: performance.now(), vis: document.visibilityState, focus: document.hasFocus(), lock: !!document.pointerLockElement, href: location.href })`)), logs.slice(-8).join(' || ').slice(0, 1500));
  if (process.env.MEASURE_SHOTS) { const shot = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 60 }); if (shot.result?.data) writeFileSync(join(process.env.MEASURE_SHOTS, `${mode}-${tier}-${name.split(' ')[0]}.jpg`), Buffer.from(shot.result.data, 'base64')); }
  for (const h of held) await key('keyUp', ...h);
  const frameLines = logs.slice(mark).filter(l => l.includes('[frame] ms a frame'));
  note(name, JSON.stringify(stats(deltas)));
  return { name, ...stats(deltas), frameLines };
};
const W = ['KeyW', 'w', 87], SPACE = ['Space', ' ', 32];
const results = [];
results.push(await phase('idle (as loaded)', async () => {}, []));
results.push(await phase('driving', () => tap('Digit2', '2', 50), [W]));
results.push(await phase('flying', () => tap('Digit4', '4', 52), [W, SPACE]));
const state = await evaluate(`(() => ({ heap: performance.memory && Math.round(performance.memory.usedJSHeapSize / 1048576) }))()`);
console.log(JSON.stringify({ mode, tier, loadSeconds, info, heapMB: state?.heap, results, errors: logs.filter(l => /Error/.test(l)).slice(0, 20), probe: logs.filter(l => /^\[[A-Z]+\] /.test(l)).slice(0, 80) }, null, 1));
ws.close(); done(); process.exit(0);
