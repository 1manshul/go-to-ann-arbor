// The game played on the native host: the shim, WebGL 2 on the machine's OpenGL, the controller, and a frame shown each
// turn of the loop until the window closes. The entry the Windows/GDK build runs (win/main_gdk.cpp).
import { installPolyfills } from './shim/polyfills.js';
import { installBrowser } from './shim/env.js';
import { createNativeWebGL2 } from './shim/webgl2-native.js';

const native = globalThis.__native;
native.ownConsole = true;
installPolyfills(native);
const decoder = new TextDecoder();
const saved = native.saveLoad ? native.saveLoad() : {};
let gl = null;
const host = {
  checkpoint: () => new Promise(r => native.macrotask(r)),
  rootURL: 'file://' + native.root.split('/').map(encodeURIComponent).join('/') + '/',
  width: 1920, height: 1080, ownTimers: true, ownClock: true, cores: 8,
  readFile: (path) => { const b = native.readFile(path); return b ? new Uint8Array(b) : null; },
  now: () => native.now(),
  log: (level, text) => native.print(`[${level}] ${text}`),
  inflate: (bytes) => new Uint8Array(native.inflate(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
  createGL: (canvas, attributes) => (gl = createNativeWebGL2(native, canvas, attributes)),
  gamepads: () => native.gamepads ? native.gamepads().map((pad) => pad && Object.assign(pad, {
    vibrationActuator: { playEffect: (type, e = {}) => { native.rumble(pad.index, e.strongMagnitude || 0, e.weakMagnitude || 0, e.leftTrigger || 0, e.rightTrigger || 0); return Promise.resolve('complete'); }, reset: () => { native.rumble(pad.index, 0, 0, 0, 0); return Promise.resolve('complete'); }, effects: ['dual-rumble', 'trigger-rumble'] },
  })) : [],
  storage: {
    get: (k) => saved[k], keys: () => Object.keys(saved),
    set: (k, v) => { saved[k] = v; native.saveStore && native.saveStore(k, v); },
    remove: (k) => { delete saved[k]; native.saveStore && native.saveStore(k, null); },
  },
};
const env = installBrowser(host, decoder.decode(host.readFile('index.html')));
for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = (...a) => host.log(level, a.map(x => typeof x === 'string' ? x : x instanceof Error ? `${x.message} ${x.stack}` : JSON.stringify(x)).join(' '));
globalThis.__onUnhandledRejection = (e) => host.log('error', 'unhandled rejection: ' + (e && e.message || e));

// (QuickJS-ng 0.18 can't evaluate the game's module graph in one go: see run-qjs.js)
const seen = new Set();
async function load(path) {
  if (seen.has(path)) return;
  seen.add(path);
  const bytes = host.readFile(path);
  if (!bytes) return;
  const dir = path.replace(/[^/]*$/, '');
  for (const m of decoder.decode(bytes).matchAll(/^(?:import|export)[^'"\n]*?from\s*['"](\.[^'"]+)['"]|^import\s*['"](\.[^'"]+)['"]/gm)) {
    const rel = new URL(m[1] || m[2], 'http://x/' + dir).pathname.slice(1);
    if (!rel.startsWith('three/') && rel !== 'lamp-device.js' && rel !== 'lamp-build.js') await load(rel);
  }
  await import(native.root + '/' + path);
}
load('js/main.js').then(() => env.loaded(), (e) => host.log('error', 'the game failed to load: ' + (e && e.stack || e)));

// the loop: what's due, a frame, the frame shown
const turn = async () => {
  if (await env.pump() && gl) gl.present();
  native.macrotask(turn);
};
native.macrotask(turn);
