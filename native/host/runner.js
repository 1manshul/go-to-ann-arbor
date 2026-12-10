// Boots the game on the shim and times its frames, the same way under any engine: node (V8, with or without its JIT)
// and the native host (QuickJS). The caller gives the host object, how to yield to its loop and how to import main.js.
import { installBrowser } from './shim/env.js';
import { createNullWebGL2 } from './shim/webgl2-null.js';

export async function run({ host, engine, yieldToLoop, importMain, pageHTML, options, out }) {
  const { tier = 'xbox', frames: wantFrames = 400, loadSeconds = 900 } = options;
  const logs = [];
  if (options.traceGL) globalThis.__traceGL = true;
  host.width = options.width || 1920; host.height = options.height || 1080; host.ownTimers = true; host.ownClock = true; host.cores = 8;
  host.query = tier === 'full' ? '?tier=full' : '';
  host.userAgent = tier === 'xbox' ? undefined : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) GoToAnnArbor/native';
  host.log = (level, text) => { logs.push(text); if (level === 'error' || options.verbose) out(`[${level}] ${text.slice(0, 700)}`); };
  if (!host.createGL) host.createGL = (canvas, attributes) => (host.gl = createNullWebGL2(canvas, attributes));
  const env = installBrowser(host, pageHTML);
  const show = (x) => typeof x === 'string' ? x : x instanceof Error ? `${x.name}: ${x.message} ${x.stack || ''}` : (() => { try { return JSON.stringify(x); } catch (e) { return String(x); } })();
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = (...a) => host.log(level, a.map(show).join(' '));
  globalThis.__onUnhandledRejection = (e) => { host.log('error', 'unhandled rejection: ' + show(e)); };

  const t0 = host.now();
  let loadError = null;
  importMain().then(() => env.loaded(), (e) => { loadError = e; host.log('error', 'main.js failed: ' + show(e)); });
  const overlayGone = () => { const o = document.getElementById('loading-overlay'); return !o || o.hidden || o.style.display === 'none' || o.style.opacity === '0' || o.classList.contains('hidden') || o.classList.contains('done'); };

  let frames = 0, loadedAt = null, said = 0;
  while (!loadError && host.now() - t0 < loadSeconds * 1000) {
    if (await env.pump()) frames++;
    await yieldToLoop();
    if (window.cityCodeLoaded && frames > 5 && overlayGone()) { loadedAt = host.now() - t0; break; }
    if (options.verbose && host.now() - said > 10000) { said = host.now(); out(`... ${((host.now() - t0) / 1000).toFixed(0)} s: "${document.getElementById('loading-status')?.textContent}", ${frames} frames`); }
  }
  out(`load: ${loadedAt ? (loadedAt / 1000).toFixed(1) + ' s' : 'NOT finished'}; frames so far ${frames}; status "${document.getElementById('loading-status')?.textContent}"; GL calls ${host.gl?.__stats?.calls ?? 'n/a'}`);

  const result = { engine, tier, loadSeconds: loadedAt && +(loadedAt / 1000).toFixed(1), phases: [] };
  const measure = async (name, n) => {
    const gl = host.gl.__stats || { calls: 0, draws: 0 }, times = [];
    const c0 = gl.calls, d0 = gl.draws;
    globalThis.__drawProbe?.phase(name);
    while (times.length < n) {
      const a = host.now(), ran = await env.pump(), b = host.now();
      if (ran) times.push(b - a);
      await yieldToLoop();
    }
    const s = [...times].sort((x, y) => x - y), mean = times.reduce((x, y) => x + y, 0) / n;
    const r = { name, frames: n, meanMs: +mean.toFixed(2), medianMs: +s[n >> 1].toFixed(2), p95Ms: +s[Math.floor(n * 0.95)].toFixed(2), maxMs: +s[n - 1].toFixed(1),
      glCallsPerFrame: Math.round((gl.calls - c0) / n), drawsPerFrame: Math.round((gl.draws - d0) / n) };
    out(JSON.stringify(r));
    globalThis.__drawProbe?.report(name, out, n);
    result.phases.push(r);
  };
  if (loadedAt && wantFrames > 0) {
    const settle = async (ms, minFrames) => { const end = host.now() + ms; let f = 0; while (host.now() < end || f < minFrames) { if (await env.pump()) f++; await yieldToLoop(); } };
    await settle(3000, 30);
    await measure('idle (as loaded)', wantFrames);
    env.key('keydown', 'Digit2', '2'); env.key('keyup', 'Digit2', '2');
    await settle(4000, 40);
    env.key('keydown', 'KeyW', 'w');
    await settle(2000, 20);
    await measure('driving', wantFrames);
    env.key('keyup', 'KeyW', 'w');
    env.key('keydown', 'Digit4', '4'); env.key('keyup', 'Digit4', '4');
    await settle(4000, 40);
    env.key('keydown', 'KeyW', 'w'); env.key('keydown', 'Space', ' ');
    await settle(2000, 20);
    await measure('flying', wantFrames);
  }
  if (host.gl?.__stats?.trace) result.glCalls = Object.fromEntries([...host.gl.__stats.byName].sort((a, b) => b[1] - a[1]));
  result.missing = Object.fromEntries(env.missing);
  result.frameLines = logs.filter(l => l.includes('[frame] ms a frame')).slice(-3);
  result.errors = [...new Set(logs.filter(l => /Error|error:|failed/i.test(l)).map(l => l.replace(/^\[[\d.]+ s\] /, '').slice(0, 300)))].slice(0, 30);
  return { result, env, logs };
}
