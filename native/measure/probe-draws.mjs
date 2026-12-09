// Where a frame's draws go: every draw three.js makes, counted by the object drawn (its name and its parents' names),
// its material and the pass (the camera's kind, and whether into a render target such as the shadow map). Imported
// before the game by run-node.mjs --probe; the runner reports it at the end of each measured phase.
import { WebGPURenderer } from 'three/webgpu';

const Renderer = Object.getPrototypeOf(WebGPURenderer.prototype);
const direct = Renderer._renderObjectDirect;
let counts = new Map(), frames = new Set();
const label = (o) => { const names = []; for (let p = o; p && names.length < 3; p = p.parent) if (p.name || p.type !== 'Group') names.push(p.name || p.type); return names.join(' < '); };
Renderer._renderObjectDirect = function (object, material, scene, camera, ...rest) {
  const target = this.getRenderTarget();
  const pass = (target ? (target.name || (target.depthTexture && !target.textures?.[0]?.image?.width ? 'depth' : 'target') + ` ${target.width}x${target.height}`) : 'screen') + ' / ' + camera.type;
  const key = `${pass} | ${label(object)} | ${material.type}${material.name ? ' ' + material.name : ''}${object.isInstancedMesh ? ` | x${object.count}` : ''}`;
  counts.set(key, (counts.get(key) || 0) + 1);
  frames.add(this.info.render.frame);
  return direct.call(this, object, material, scene, camera, ...rest);
};
globalThis.__drawProbe = {
  phase() { counts = new Map(); frames = new Set(); },
  report(name, out, frameCount) {
    const n = Math.max(1, frameCount || frames.size), rows = [...counts].sort((a, b) => b[1] - a[1]);
    const byPass = new Map();
    for (const [k, c] of rows) { const p = k.split(' | ')[0]; byPass.set(p, (byPass.get(p) || 0) + c); }
    out(`[draws] ${name}: ${(rows.reduce((s, r) => s + r[1], 0) / n).toFixed(1)} a frame over ${n} frames; by pass: ${[...byPass].map(([p, c]) => `${p} ${(c / n).toFixed(1)}`).join(', ')}`);
    for (const [k, c] of rows) out(`[draws]   ${(c / n).toFixed(2).padStart(6)}  ${k}`);
  },
};
