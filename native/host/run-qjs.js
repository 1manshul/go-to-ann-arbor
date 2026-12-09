// The game under the native host (core/host.c: QuickJS) on the shim, drawing nothing: its JavaScript alone, interpreted.
// Usage: host <Web folder> run-qjs.js [--frames N] [--tier xbox|full] [--verbose]
import { installPolyfills } from './shim/polyfills.js';
import { run } from './runner.js';

const native = globalThis.__native;
native.ownConsole = true;
installPolyfills(native);
const arg = (name, fallback) => { const i = native.args.indexOf('--' + name); return i < 0 ? fallback : native.args[i + 1]; };
const rootURL = 'file://' + native.root.split('/').map(encodeURIComponent).join('/') + '/';
const decoder = new TextDecoder();
const host = {
  checkpoint: () => new Promise(r => native.macrotask(r)),
  rootURL,
  readFile: (path) => { const b = native.readFile(path); return b ? new Uint8Array(b) : null; },
  now: () => native.now(),
  inflate: (bytes) => new Uint8Array(native.inflate(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
};
// QuickJS-ng 0.18 never finishes evaluating the game's module graph when main.js is imported in one go (its modules that
// await at their top level, among modules that import each other in circles, are left waiting; node and browsers run
// the same graph). Imported one at a time, what a module imports before the module itself, every one of them
// evaluates. So the graph is walked here first. A shipped build would bundle the modules ahead of time anyway.
async function importLeavesFirst(entry) {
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
const { result } = await run({
  host, out: (text) => native.print(text), pageHTML: decoder.decode(host.readFile('index.html')),
  yieldToLoop: () => new Promise(r => native.macrotask(r)),
  engine: native.engine,
  importMain: () => importLeavesFirst('js/main.js'),
  options: { tier: arg('tier', 'xbox'), frames: Number(arg('frames', 400)), loadSeconds: Number(arg('load-seconds', 1800)), verbose: native.args.includes('--verbose') },
});
result.heapMB = Math.round(native.memory() / 1048576);
native.print('RESULT ' + JSON.stringify(result));
native.exit(0);
