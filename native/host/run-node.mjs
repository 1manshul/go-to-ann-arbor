// The game under node on the shim, drawing nothing: its JavaScript alone. `node --jitless run-node.mjs` is V8's
// interpreter. Usage: node [--jitless] run-node.mjs [--frames N] [--tier xbox|full] [--verbose] [--probe module.mjs]
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { register } from 'node:module';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { performance as clock } from 'node:perf_hooks';
import { run } from './runner.js';

const HERE = dirname(fileURLToPath(import.meta.url)), WEB = join(HERE, '..', '..', 'Web');
const arg = (name, fallback) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : process.argv[i + 1]; };
const tier = arg('tier', 'xbox');
const rootURL = pathToFileURL(WEB).href + '/';

// the page's import map, and the two files Lamp writes beside its runtime in each copy
const hooks = `
const ROOT = ${JSON.stringify(rootURL)};
const MAP = { 'three': 'three/three.webgpu.js', 'three/webgpu': 'three/three.webgpu.js', 'three/tsl': 'three/three.tsl.js' };
const DEVICE = ${JSON.stringify(tier === 'xbox' ? '{"layout":"xbox","controller":"xbox"}' : '{}')};
export async function resolve(specifier, context, next) {
  if (MAP[specifier]) return { url: ROOT + MAP[specifier], shortCircuit: true };
  if (specifier.startsWith('three/addons/')) return { url: ROOT + 'three/addons/' + specifier.slice(13), shortCircuit: true };
  let at = null; try { at = new URL(specifier, context.parentURL).href; } catch {}
  if (at === ROOT + 'lamp-device.js') return { url: 'data:text/javascript,' + encodeURIComponent('export default ' + DEVICE + ';'), shortCircuit: true };
  if (at === ROOT + 'lamp-build.js') return { url: 'data:text/javascript,' + encodeURIComponent('export default "native";'), shortCircuit: true };
  return next(specifier, context);
}`;
register('data:text/javascript,' + encodeURIComponent(hooks));

const yieldToLoop = ((si) => () => new Promise(r => si(r)))(setImmediate);
const out = (text) => process.stderr.write(text + '\n');
const host = {
  checkpoint: yieldToLoop,
  rootURL,
  readFile: (path) => { const f = join(WEB, path); try { return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; } catch { return null; } },
  now: () => clock.now(),
  inflate: (bytes) => new Uint8Array(gunzipSync(bytes)),
};
if (arg('probe')) await import(pathToFileURL(resolve(arg('probe'))).href);
process.on('uncaughtException', (e) => out('uncaught: ' + (e && e.stack || e)));
process.on('unhandledRejection', (e) => globalThis.__onUnhandledRejection?.(e));
const { result } = await run({
  host, yieldToLoop, out, pageHTML: readFileSync(join(WEB, 'index.html'), 'utf8'),
  engine: process.execArgv.includes('--jitless') ? `V8 ${process.versions.v8} jitless (node)` : `V8 ${process.versions.v8} JIT (node)`,
  importMain: () => import(rootURL + 'js/main.js'),
  options: { tier, frames: Number(arg('frames', 400)), loadSeconds: Number(arg('load-seconds', 900)), verbose: process.argv.includes('--verbose'), traceGL: process.argv.includes('--trace-gl') },
});
process.stdout.write(JSON.stringify(result, null, 1) + '\n');
process.exit(0);
