// The game drawn by the native host: QuickJS, the shim and WebGL 2 on the machine's OpenGL, no browser anywhere.
// Runs some frames, says how long they took and writes one as a PNG.
// Usage: host <Web folder> run-gl.js --out frame.png [--frames N] [--tier xbox|full] [--size 1280x720] [--mode car|helicopter]
import { installPolyfills } from './shim/polyfills.js';
import { createNativeWebGL2 } from './shim/webgl2-native.js';
import { run } from './runner.js';

const native = globalThis.__native;
native.ownConsole = true;
installPolyfills(native);
const arg = (name, fallback) => { const i = native.args.indexOf('--' + name); return i < 0 ? fallback : native.args[i + 1]; };
const [width, height] = arg('size', '1280x720').split('x').map(Number);
const decoder = new TextDecoder();
const host = {
  checkpoint: () => new Promise(r => native.macrotask(r)),
  rootURL: 'file://' + native.root.split('/').map(encodeURIComponent).join('/') + '/',
  readFile: (path) => { const b = native.readFile(path); return b ? new Uint8Array(b) : null; },
  now: () => native.now(),
  inflate: (bytes) => new Uint8Array(native.inflate(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
  createGL: (canvas, attributes) => { const gl = createNativeWebGL2(native, canvas, attributes); host.gl = gl; if (gl) native.print(`OpenGL: ${gl.getParameter(0x9246)}, ${gl.getParameter(gl.VERSION)}`); return gl; },
};
async function importLeavesFirst(entry) {      // see run-qjs.js
  const seen = new Set();
  const walk = async (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    const bytes = host.readFile(path);
    if (!bytes) return;
    const dir = path.replace(/[^/]*$/, '');
    for (const m of decoder.decode(bytes).matchAll(/^(?:import|export)[^'"\n]*?from\s*['"](\.[^'"]+)['"]|^import\s*['"](\.[^'"]+)['"]/gm)) {
      const rel = new URL(m[1] || m[2], 'http://x/' + dir).pathname.slice(1);
      if (!rel.startsWith('three/') && rel !== 'lamp-device.js' && rel !== 'lamp-build.js') await walk(rel);
    }
    await import(native.root + '/' + path);
  };
  await walk(entry);
}
const yieldToLoop = () => new Promise(r => native.macrotask(r));
const { result, env } = await run({
  host, out: (text) => native.print(text), pageHTML: decoder.decode(host.readFile('index.html')), yieldToLoop, engine: native.engine,
  importMain: () => importLeavesFirst('js/main.js'),
  options: { tier: arg('tier', 'xbox'), frames: 0, loadSeconds: Number(arg('load-seconds', 1800)), verbose: native.args.includes('--verbose'), width, height },
});
const shoot = (name) => { const ok = native.writePNG(name, host.gl.readCanvas(), host.gl.canvas.width, host.gl.canvas.height); native.print(`${ok ? 'wrote' : 'could not write'} ${name} (${host.gl.canvas.width}x${host.gl.canvas.height})`); };
if (result.loadSeconds && host.gl) {
  const frames = Number(arg('frames', 120)), out = arg('out', 'frame.png');
  const runFrames = async (n) => { const times = []; while (times.length < n) { const a = native.now(), ran = await env.pump(); if (ran) { host.gl.finish(); times.push(native.now() - a); } await yieldToLoop(); } times.sort((x, y) => x - y); return { medianMs: +times[n >> 1].toFixed(1), p95Ms: +times[Math.floor(n * 0.95)].toFixed(1) }; };
  result.phases.push({ name: 'as loaded', ...await runFrames(frames) });
  shoot(out);
  const mode = arg('mode', 'car');
  env.key('keydown', mode === 'helicopter' ? 'Digit4' : 'Digit2', mode === 'helicopter' ? '4' : '2'); env.key('keyup', mode === 'helicopter' ? 'Digit4' : 'Digit2', '');
  await runFrames(40);
  env.key('keydown', 'KeyW', 'w'); if (mode === 'helicopter') env.key('keydown', 'Space', ' ');
  result.phases.push({ name: mode === 'helicopter' ? 'flying' : 'driving', ...await runFrames(frames) });
  shoot(out.replace(/\.png$/, `-${mode}.png`));
  result.gl = { calls: host.gl.__stats.calls, draws: host.gl.__stats.draws, placeholderUploads: host.gl.__stats.placeholderUploads, error: host.gl.getError() };
}
native.print('RESULT ' + JSON.stringify(result));
native.exit(0);
