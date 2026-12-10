// The game under the Hermes host (hermes/host_hermes.cpp) on the shim, drawing nothing unless the host has graphics:
// its JavaScript alone, as Hermes bytecode or compiled ahead of time by Static Hermes. Hermes loads no modules, so
// this file and the game are bundled into one script first (hermes/bundle.mjs), the game as globalThis.__gameMain.
// Usage: host-hermes <Web folder> <bundle> [--frames N] [--tier xbox|full] [--verbose] [--out frame.png [--size 1920x1080] [--mode car|helicopter]]
import { installPolyfills } from './shim/polyfills.js';
import { run } from './runner.js';
import { createNativeWebGL2 } from './shim/webgl2-native.js';

const native = globalThis.__native;
native.ownConsole = true;
installPolyfills(native);
const arg = (name, fallback) => { const i = native.args.indexOf('--' + name); return i < 0 ? fallback : native.args[i + 1]; };
const rootURL = 'file://' + native.root.split('/').map(encodeURIComponent).join('/') + '/';
globalThis.__rootURL = rootURL;
globalThis.__lampDevice = arg('tier', 'xbox') === 'xbox' ? { layout: 'xbox', controller: 'xbox' } : {};
const decoder = new TextDecoder();
const host = {
  checkpoint: () => new Promise(r => native.macrotask(r)),
  rootURL,
  readFile: (path) => { const b = native.readFile(path); return b ? new Uint8Array(b) : null; },
  now: () => native.now(),
  inflate: (bytes) => new Uint8Array(native.inflate(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
};
// with --out and a host that has graphics, the game is drawn (as run-gl.js does it under QuickJS) and a frame kept
const out = arg('out'), drawing = !!out && typeof native.createGL === 'function';
const [width, height] = arg('size', '1920x1080').split('x').map(Number);
if (drawing) host.createGL = (canvas, attributes) => { const gl = createNativeWebGL2(native, canvas, attributes); host.gl = gl; if (gl) native.print(`OpenGL: ${gl.getParameter(0x9246)}, ${gl.getParameter(gl.VERSION)}`); return gl; };
const yieldToLoop = () => new Promise(r => native.macrotask(r));
(async () => {
  try {
    const frames = Number(arg('frames', drawing ? 120 : 400));
    const { result, env } = await run({
      host, out: (text) => native.print(text), pageHTML: decoder.decode(host.readFile('index.html')), yieldToLoop, engine: native.engine,
      importMain: () => globalThis.__gameMain(),
      options: { tier: arg('tier', 'xbox'), frames: drawing ? 0 : frames, loadSeconds: Number(arg('load-seconds', 1800)), verbose: native.args.includes('--verbose'), width, height },
    });
    if (drawing && result.loadSeconds && host.gl) {
      const shoot = (name) => { const ok = native.writePNG(name, host.gl.readCanvas(), host.gl.canvas.width, host.gl.canvas.height); native.print(`${ok ? 'wrote' : 'could not write'} ${name} (${host.gl.canvas.width}x${host.gl.canvas.height})`); };
      const runFrames = async (n) => { const times = []; while (times.length < n) { const a = native.now(), ran = await env.pump(); if (ran) { host.gl.finish(); times.push(native.now() - a); } await yieldToLoop(); } times.sort((x, y) => x - y); return { medianMs: +times[n >> 1].toFixed(1), p95Ms: +times[Math.floor(n * 0.95)].toFixed(1) }; };
      result.phases.push({ name: 'as loaded', ...await runFrames(frames) });
      shoot(out);
      const mode = arg('mode', 'car'), key = mode === 'helicopter' ? ['Digit4', '4'] : ['Digit2', '2'];
      env.key('keydown', ...key); env.key('keyup', key[0], '');
      await runFrames(40);
      env.key('keydown', 'KeyW', 'w'); if (mode === 'helicopter') env.key('keydown', 'Space', ' ');
      result.phases.push({ name: mode === 'helicopter' ? 'flying' : 'driving', ...await runFrames(frames) });
      shoot(out.replace(/\.png$/, `-${mode}.png`));
      result.gl = { calls: host.gl.__stats.calls, draws: host.gl.__stats.draws, placeholderUploads: host.gl.__stats.placeholderUploads, error: host.gl.getError() };
    }
    result.heapMB = Math.round(native.memory() / 1048576);
    native.print('RESULT ' + JSON.stringify(result));
    native.exit(0);
  } catch (e) { native.print('run failed: ' + (e && (e.stack || e.message) || e)); native.exit(1); }
})();
