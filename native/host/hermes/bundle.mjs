// One script for Hermes out of the game's modules and the host's shim: Hermes loads no modules, has no import.meta and
// no import(). The game's files are read as they are and changed only in passing, never on disk:
//   - the page's import map (three, three/tsl, three/addons/) and Lamp's two written files are resolved here;
//   - import.meta becomes an object with the module's file: address, under the root the host gives at run time;
//   - import('a written-out path') becomes an ordinary import of that module, so it is evaluated whether or not
//     the import() is reached (animals.js's birds, lamp-game.js's three); any other import() rejects;
//   - the game's modules, some of which await at their top level, become the body of one async function,
//     globalThis.__gameMain, which the entry (../run-hermes.js) calls once the shim's browser is in place.
// Usage: node bundle.mjs <Web folder> <out.js>      (esbuild is taken from NODE_PATH or beside this file)
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(process.env.ESBUILD_FROM ? path.resolve(process.env.ESBUILD_FROM) + '/' : import.meta.url);
const esbuild = require('esbuild');
const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(process.argv[2]), out = path.resolve(process.argv[3]);

const game = {
  name: 'game',
  setup(build) {
    build.onResolve({ filter: /^three(\/webgpu)?$/ }, () => ({ path: path.join(web, 'three/three.webgpu.js') }));
    build.onResolve({ filter: /^three\/tsl$/ }, () => ({ path: path.join(web, 'three/three.tsl.js') }));
    build.onResolve({ filter: /^three\/addons\// }, (a) => ({ path: path.join(web, 'three/addons', a.path.slice(13)) }));
    build.onResolve({ filter: /lamp-(device|build)\.js$/ }, (a) => ({ path: a.path.includes('device') ? 'device' : 'build', namespace: 'lamp' }));
    build.onLoad({ filter: /.*/, namespace: 'lamp' }, (a) => ({ contents: a.path === 'device' ? 'export default globalThis.__lampDevice || {};' : 'export default "native";', loader: 'js' }));
    build.onLoad({ filter: /\.js$/, namespace: 'file' }, (a) => {
      let source = readFileSync(a.path, 'utf8'), head = '';
      if (!a.path.startsWith(web + path.sep)) return { contents: source, loader: 'js' };
      const rel = path.relative(web, a.path).split(path.sep).map(encodeURIComponent).join('/');
      if (/\bimport\.meta\b/.test(source)) {
        head += `const __importMeta = { url: globalThis.__rootURL + ${JSON.stringify(rel)} };\n`;
        source = source.replace(/\bimport\.meta\b/g, '__importMeta');
      }
      let n = 0;
      source = source.replace(/\bimport\(\s*(['"])([^'"]+)\1\s*\)/g, (all, q, spec) => { const name = `__imported${n++}`; head += `import * as ${name} from ${JSON.stringify(spec)};\n`; return `Promise.resolve(${name})`; });
      source = source.replace(/(^|[^.\w$])import\(/g, '$1__noImport(');
      return { contents: head + source, loader: 'js' };
    });
  },
};
const common = { bundle: true, target: 'es2022', write: false, logLevel: 'warning', legalComments: 'none', charset: 'utf8' };
const t0 = Date.now();
const g = await esbuild.build({ ...common, entryPoints: [path.join(web, 'js/main.js')], format: 'esm', plugins: [game], metafile: true });
let body = g.outputFiles[0].text;
// what main.js exports is nobody's to import here
body = body.replace(/\nexport\s*\{[^}]*\};?\s*$/, '\n');
if (/^export\s/m.test(body)) throw new Error('the game bundle still exports something');
const s = await esbuild.build({ ...common, entryPoints: [path.join(here, '../run-hermes.js')], format: 'iife' });
const text = `globalThis.__noImport = (what) => Promise.reject(new Error('import() of ' + what + ': not in a bundle'));\n`
  + `globalThis.__gameMain = async function () {\n'use strict';\n${body}\n};\n${s.outputFiles[0].text}`;
writeFileSync(out, text);
console.log(`${Object.keys(g.metafile.inputs).length} modules, ${(text.length / 1048576).toFixed(2)} MB, ${Date.now() - t0} ms -> ${out}`);
